const { spawn } = require('node:child_process');
const path = require('node:path');

const timeoutMs = 8_000;
const outputLimit = 1024 * 1024;
const windows = { fiveHour: 300, weekly: 10_080 };
const loginRequired = /please sign in|not logged in|not authenticated|authentication required|not signed in/i;

function unavailable(name, status, message) {
  return {
    available: false, source: name + '-cli', status, message, planType: null,
    fiveHour: null, weekly: null, fetchedAt: new Date().toISOString()
  };
}

function quotaWindow(remainingPercent, windowMinutes, resetsAt) {
  if (!Number.isFinite(remainingPercent)) return null;
  const remaining = Math.max(0, Math.min(100, remainingPercent));
  const timestamp = typeof resetsAt === 'number' ? resetsAt * 1000 : Date.parse(resetsAt);
  return {
    remainingPercent: remaining,
    usedPercent: 100 - remaining,
    windowMinutes,
    resetsAt: Number.isFinite(new Date(timestamp).getTime()) && timestamp > 0
      ? new Date(timestamp).toISOString()
      : null,
    resetCountdown: '—'
  };
}

function agentQuota(name, fiveHour, weekly, planType = null) {
  if (!fiveHour && !weekly) return unavailable(name, 'error', '当前账号未提供 5h / 周额度');
  return {
    available: true, source: name + '-cli', status: 'ok', message: null,
    fiveHour, weekly, planType, fetchedAt: new Date().toISOString()
  };
}

function parseCodexRateLimits(result) {
  const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  const buckets = [limits?.primary, limits?.secondary];
  const getWindow = (minutes) => {
    const bucket = buckets.find((item) => item?.windowDurationMins === minutes);
    return Number.isFinite(bucket?.usedPercent)
      ? quotaWindow(100 - bucket.usedPercent, minutes, bucket.resetsAt)
      : null;
  };
  return agentQuota('codex', getWindow(windows.fiveHour), getWindow(windows.weekly), limits?.planType);
}

function parseAgyUsageOutput(shared, stdout, combinedOutput) {
  const parse = shared.parseAgyUsageOutput;
  let data;
  try {
    data = JSON.parse(stdout.trim());
  } catch {
    return parse?.(combinedOutput) ?? unavailable('agy', 'error', '无法读取 AGY CLI 返回的额度');
  }
  const groups = data?.command?.data?.groups;
  const parsed = parse?.(combinedOutput);
  if (!Array.isArray(groups)) return parse?.(data) ?? parsed ?? agentQuota('agy', null, null);
  // The native CLI emits groups with fractional bucket values in this envelope.
  const modelGroups = groups.filter((group) => Array.isArray(group?.buckets) && group.buckets.length);
  const group = modelGroups.find((item) => /gemini/i.test(item.name) ||
    item.buckets.some((bucket) => /^gemini-/i.test(bucket?.id))) ?? modelGroups[0];
  const getWindow = (name, minutes) => {
    const bucket = group?.buckets.find((item) => !item?.disabled &&
      (item?.window ?? item?.id?.split('-').at(-1)) === name);
    const fraction = bucket?.remaining_fraction;
    return Number.isFinite(fraction) ? quotaWindow(fraction * 100, minutes, bucket.reset_time) : null;
  };
  return agentQuota('agy', getWindow('5h', windows.fiveHour), getWindow('weekly', windows.weekly));
}

async function runCli(name, customBin, installPath, run) {
  const fallback = process.platform === 'win32' && process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, ...installPath)
    : null;
  for (const bin of new Set([customBin, name, fallback].filter(Boolean))) {
    try {
      return await run(bin);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        return unavailable(name, 'error', error.code === 'ETIMEDOUT'
          ? `${name} CLI 读取额度超时`
          : `暂时无法读取 ${name} CLI 额度`);
      }
    }
  }
  return unavailable(name, 'not_installed', `未检测到本机 ${name} CLI`);
}

function readCodexQuota(shared, customBin) {
  const parse = shared.parseCodexRateLimits ?? parseCodexRateLimits;
  const signedOut = () => unavailable('codex', 'unauthenticated', '终端运行 codex login 登录后即可显示');
  return runCli('codex', customBin, ['Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'], (bin) =>
    new Promise((resolve, reject) => {
      const child = spawn(bin, ['app-server'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      let buffer = '';
      let stderr = '';
      let initialized = false;
      let finished = false;
      const timeout = setTimeout(() => finish(Object.assign(new Error(), { code: 'ETIMEDOUT' })), timeoutMs);
      function finish(error, value) {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        child.stdin.destroy();
        if (child.exitCode === null && child.signalCode === null) child.kill();
        if (error) reject(error);
        else resolve(value);
      }
      function send(message) {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
      }
      child.on('error', finish);
      child.stdin.on('error', () => {});
      child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-outputLimit); });
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        if (finished) return;
        buffer += chunk;
        if (buffer.length > outputLimit) return finish(new Error());
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message?.id === 1 && !initialized && !message.error) {
            initialized = true;
            send({ method: 'initialized' });
            send({ id: 2, method: 'account/rateLimits/read', params: {} });
          } else if ((message?.id === 1 || message?.id === 2) && message.error) {
            const auth = loginRequired.test(message.error.message) || /chatgpt authentication/i.test(message.error.message);
            return auth ? finish(null, signedOut()) : finish(new Error());
          } else if (message?.id === 2 && initialized) {
            try { return finish(null, parse(message.result)); } catch (error) { return finish(error); }
          }
        }
      });
      child.on('close', () => loginRequired.test(stderr) ? finish(null, signedOut()) : finish(new Error()));
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'resetwatch', version: '1.1.0' } } });
    })
  );
}

function readAgyQuota(shared, customBin) {
  return runCli('agy', customBin, ['agy', 'bin', 'agy.exe'], (bin) =>
    new Promise((resolve, reject) => {
      const child = spawn(bin, ['usage', '--json'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => {
        child.kill();
        reject(Object.assign(new Error(), { code: 'ETIMEDOUT' }));
      }, timeoutMs);
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        stdout += chunk;
        if (stdout.length <= outputLimit) return;
        clearTimeout(timeout);
        child.kill();
        reject(new Error());
      });
      child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr = (stderr + chunk).slice(-outputLimit); });
      child.on('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timeout);
        const output = stdout + '\n' + stderr;
        if (loginRequired.test(code === 0 ? stdout : output)) {
          resolve(unavailable('agy', 'unauthenticated', '终端运行 agy login 登录后即可显示'));
          return;
        }
        if (code !== 0) { reject(new Error()); return; }
        try {
          resolve(parseAgyUsageOutput(shared, stdout, output));
        } catch (error) {
          reject(error);
        }
      });
    })
  );
}

async function readLocalQuotas(shared, options = {}) {
  const [codex, agy] = await Promise.all([
    readCodexQuota(shared, options.codexBin),
    readAgyQuota(shared, options.agyBin)
  ]);
  return { fetchedAt: new Date().toISOString(), codex, agy };
}

module.exports = { readCodexQuota, readAgyQuota, readLocalQuotas };
