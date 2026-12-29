package com.resetwatch.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.work.WorkInfo
import androidx.work.WorkManager
import com.resetwatch.app.data.DEFAULT_AGY_NAME
import com.resetwatch.app.data.DEFAULT_CODEX_NAME
import com.resetwatch.app.data.MAX_CHARACTER_NAME_LENGTH
import com.resetwatch.app.data.MascotPack
import com.resetwatch.app.data.Mood
import com.resetwatch.app.data.PrefsStore
import com.resetwatch.app.data.QuotaWindow
import com.resetwatch.app.data.ResetPreferences
import com.resetwatch.app.data.ResetRepository
import com.resetwatch.app.data.ResetTarget
import com.resetwatch.app.data.activeSchedule
import com.resetwatch.app.data.badge
import com.resetwatch.app.data.elapsedTime
import com.resetwatch.app.data.limitCharacterName
import com.resetwatch.app.data.line
import com.resetwatch.app.data.localLabel
import com.resetwatch.app.data.mood
import com.resetwatch.app.data.validProxyUrl
import com.resetwatch.app.widget.ResetWidget2x2Receiver
import com.resetwatch.app.widget.ResetWidget4x1Receiver
import com.resetwatch.app.widget.ResetWidget4x2Receiver
import com.resetwatch.app.widget.WidgetMascotResolver
import com.resetwatch.app.worker.ResetPollWorker
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val Cloud = Color(0xFFF8F7FF)
private val Pearl = Color.White
private val Violet = Color(0xFF7C3AED)
private val Ink = Color(0xFF1E1B3A)
private val Muted = Color(0xFF645B80)
private val Mint = Color(0xFF10B981)
private val DarkMint = Color(0xFF087D61)
private val Lilac = Color(0xFFEEE6FF)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ResetWatchScreen(prefs: PrefsStore) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val preferences by prefs.state.collectAsStateWithLifecycle(initialValue = ResetPreferences())
    var now by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(preferences.snapshot?.fetchedAt) {
        while (true) {
            now = Instant.now()
            delay(30_000)
        }
    }
    val workFlow = remember(context) {
        WorkManager.getInstance(context).getWorkInfosForUniqueWorkFlow(ResetPollWorker.REFRESH_WORK)
    }
    val work by workFlow.collectAsStateWithLifecycle(initialValue = emptyList())
    val refreshing = work.any { it.state == WorkInfo.State.RUNNING }
    val queued = !refreshing && work.any { it.state == WorkInfo.State.ENQUEUED }
    var permissionGranted by remember {
        mutableStateOf(context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        permissionGranted = context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        permissionGranted = it
    }
    var avatarTarget by rememberSaveable { mutableStateOf(ResetTarget.CODEX) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) {
            val target = avatarTarget
            scope.launch {
                try {
                    val path = WidgetMascotResolver.saveAvatar(context, target, uri)
                    prefs.setAvatar(target, path)
                    ResetRepository.updateWidgets(context)
                } catch (_: IOException) {
                    Toast.makeText(context, "无法读取或保存这张图片", Toast.LENGTH_SHORT).show()
                } catch (_: SecurityException) {
                    Toast.makeText(context, "无法访问这张图片", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    MaterialTheme(colorScheme = lightColorScheme(
        primary = Violet, background = Cloud, surface = Pearl, onSurface = Ink,
        onBackground = Ink, secondaryContainer = Lilac, onSecondaryContainer = Ink,
    )) {
        Scaffold(
            containerColor = Cloud,
            contentWindowInsets = WindowInsets.safeDrawing,
            topBar = {
                TopAppBar(
                    title = { Text("✦ ResetWatch", fontWeight = FontWeight.Bold, color = Violet) },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Cloud),
                    actions = {
                        if (refreshing) {
                            CircularProgressIndicator(Modifier.padding(end = 18.dp).size(20.dp), strokeWidth = 2.dp)
                        } else {
                            TextButton(onClick = { ResetPollWorker.refresh(context) }) { Text("↻ 刷新") }
                        }
                    },
                )
            },
        ) { padding ->
            Column(
                Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                val snapshot = preferences.snapshot
                val unavailable = snapshot?.unavailable.orEmpty()
                val lastSync = listOfNotNull(snapshot?.codex?.syncedAt, snapshot?.agy?.syncedAt).maxOrNull()
                val syncLabel = when {
                    refreshing -> "正在同步"
                    queued -> "等待网络或系统安排刷新"
                    unavailable.isNotEmpty() -> "${unavailable.joinToString("、") { it.title }} 暂未同步"
                    lastSync != null -> "最近同步 ${lastSync.localLabel()}"
                    else -> "等待首次同步"
                }
                Text(syncLabel, color = Muted, style = MaterialTheme.typography.labelLarge)
                if (Build.VERSION.SDK_INT >= 33 && preferences.notificationsEnabled && !permissionGranted) {
                    PearlCard {
                        Text("允许系统通知后，可接收额度重置和预告提醒。")
                        TextButton(onClick = { permission.launch(Manifest.permission.POST_NOTIFICATIONS) }) {
                            Text("允许通知")
                        }
                    }
                }
                ResetTarget.entries.forEach { target -> StatusCard(preferences, target, now) }
                Timeline(preferences)
                PearlCard {
                    SectionTitle("角色外观")
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        MascotPack.entries.forEach { pack ->
                            FilterChip(
                                selected = preferences.pack == pack, label = { Text(pack.label) },
                                onClick = {
                                    scope.launch {
                                        prefs.setPack(pack)
                                        ResetRepository.updateWidgets(context)
                                    }
                                },
                            )
                        }
                    }
                    ResetTarget.entries.forEach { target ->
                        Text("${target.title} · ${preferences.characterName(target)}", fontWeight = FontWeight.Medium)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            TextButton(onClick = {
                                avatarTarget = target
                                picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            }) { Text("从相册选图") }
                            TextButton(
                                enabled = preferences.avatars[target] != null,
                                onClick = {
                                    scope.launch {
                                        prefs.setAvatar(target, null)
                                        ResetRepository.updateWidgets(context)
                                    }
                                },
                            ) { Text("恢复默认") }
                        }
                    }
                }
                SettingsCard(prefs, preferences)
                Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
                    Text("数据来源", color = Muted, style = MaterialTheme.typography.labelMedium)
                    listOf("tibosay.com", "didcodexreset.com", "agyresets.com").forEach { domain ->
                        TextButton(onClick = { openWebLink(context, "https://$domain") }) { Text(domain) }
                    }
                }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

@Composable
private fun StatusCard(preferences: ResetPreferences, target: ResetTarget, now: Instant) {
    val context = LocalContext.current
    val status = preferences.snapshot?.get(target)
    val mood = status.mood(now)
    val latest = status?.latestReset
    val scheduled = status?.activeSchedule(now)
    val accent = if (mood == Mood.SPARKLE) DarkMint else Violet
    PearlCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Mascot(preferences, target, mood)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("${target.title} · ${preferences.characterName(target)}", color = Ink, fontWeight = FontWeight.SemiBold)
                Text(
                    (if (mood == Mood.SPARKLE) "✨ " else "") + elapsedTime(latest?.resetAt, now),
                    style = MaterialTheme.typography.headlineSmall, color = accent, fontWeight = FontWeight.Bold,
                )
                Text(
                    if (target in preferences.snapshot?.unavailable.orEmpty() && status != null) "沿用上次同步数据"
                    else status.badge(now),
                    color = Muted, style = MaterialTheme.typography.labelMedium,
                )
            }
        }
        val quota = preferences.quota(target)
        if (quota != null && (quota.fiveHour != null || quota.weekly != null)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                quota.fiveHour?.let { QuotaPill("5h 剩余", it, now, Lilac, Violet, Modifier.weight(1f)) }
                quota.weekly?.let { QuotaPill("周剩余", it, now, Color(0xFFDDF7EB), DarkMint, Modifier.weight(1f)) }
            }
        }
        if (scheduled != null) {
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Lilac).padding(10.dp)) {
                Text(scheduled.scheduledFor?.localLabel()?.let { "已预告 · $it" } ?: "已预告 · 时间待定", color = Violet)
                scheduled.sourceUrl?.let { url ->
                    TextButton(onClick = { openWebLink(context, url) }) { Text("查看预告原帖 ↗") }
                }
            }
        }
        Text(
            target.line(mood, preferences.codexName, preferences.agyName),
            Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Cloud).padding(10.dp),
            color = Muted,
        )
        if (status != null) {
            HeatBar(status.history.map { it.resetAt }, now)
            status.oracle?.let { oracle ->
                val chance = oracle.chance24h?.let { "24 小时重置预测 ${it.toInt()}%" }
                val note = listOfNotNull(oracle.tiboWorkLabelZh, chance).joinToString(" · ")
                if (note.isNotEmpty()) Text(note, color = Muted, style = MaterialTheme.typography.labelMedium)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(
                    onClick = { openWebLink(context, latest?.sourceUrl) }, enabled = latest?.sourceUrl != null,
                ) { Text("重置原帖 ↗") }
                if (status.source in listOf("tibosay.com", "didcodexreset.com", "agyresets.com")) {
                    TextButton(onClick = { openWebLink(context, "https://${status.source}") }) { Text(status.source) }
                }
            }
        }
    }
}

@Composable
private fun QuotaPill(
    label: String,
    window: QuotaWindow,
    now: Instant,
    background: Color,
    accent: Color,
    modifier: Modifier,
) {
    val color = when {
        window.remainingPercent < 20 -> Color(0xFFE11D48)
        window.remainingPercent < 50 -> Color(0xFFD97706)
        else -> accent
    }
    val fraction = (window.remainingPercent / 100).toFloat()
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier.clip(shape).background(background).padding(horizontal = 10.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text("$label ${window.percentLabel}", color = Ink, fontWeight = FontWeight.SemiBold,
            style = MaterialTheme.typography.labelLarge)
        window.countdownAt(now)?.let {
            Text(it, color = Muted, style = MaterialTheme.typography.labelSmall)
        }
        Box(
            Modifier.fillMaxWidth().height(4.dp).clip(shape).background(color.copy(alpha = 0.18f))
                .semantics { progressBarRangeInfo = ProgressBarRangeInfo(fraction, 0f..1f) },
        ) {
            Box(Modifier.fillMaxWidth(fraction).height(4.dp).clip(shape).background(color))
        }
    }
}

private fun QuotaWindow.countdownAt(now: Instant): String? {
    val reset = resetsAt ?: return resetCountdown?.let { "$it 后重置" }
    if (reset <= now) return "待同步重置结果"
    val minutes = Duration.between(now, reset).toMinutes()
    return when {
        minutes >= 1440 -> "${minutes / 1440}天${minutes / 60 % 24}小时后重置"
        minutes >= 60 -> "${minutes / 60}小时${minutes % 60}分后重置"
        minutes > 0 -> "${minutes}分后重置"
        else -> "不到 1 分钟后重置"
    }
}

@Composable
private fun Mascot(preferences: ResetPreferences, target: ResetTarget, mood: Mood) {
    val path = preferences.avatars[target]
    var bitmap by remember(path, preferences.avatarRevision) { mutableStateOf<android.graphics.Bitmap?>(null) }
    LaunchedEffect(path, preferences.avatarRevision) {
        bitmap = withContext(Dispatchers.IO) { path?.let(WidgetMascotResolver::readAvatar) }
    }
    val modifier = Modifier.size(82.dp).clip(RoundedCornerShape(20.dp)).background(Cloud).padding(4.dp)
    val custom = bitmap
    val name = preferences.characterName(target)
    if (custom == null) {
        Image(painterResource(WidgetMascotResolver.drawable(preferences.pack, target, mood)), name, modifier)
    } else {
        Image(custom.asImageBitmap(), name, modifier)
    }
}

@Composable
private fun HeatBar(events: List<Instant>, now: Instant) {
    val zone = ZoneId.systemDefault()
    val today = now.atZone(zone).toLocalDate()
    val counts = remember(events, today, zone) {
        events.groupingBy { it.atZone(zone).toLocalDate() }.eachCount()
    }
    Text("近 14 天重置记录", color = Muted, style = MaterialTheme.typography.labelMedium)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        for (offset in 13 downTo 0) {
            val count = counts[today.minusDays(offset.toLong())] ?: 0
            val color = when (count) {
                0 -> Lilac
                1 -> Mint.copy(alpha = 0.65f)
                else -> DarkMint
            }
            Box(Modifier.weight(1f).height(7.dp).clip(RoundedCornerShape(3.dp)).background(color))
        }
    }
}

@Composable
private fun Timeline(preferences: ResetPreferences) {
    val context = LocalContext.current
    val snapshot = preferences.snapshot
    val events = listOfNotNull(snapshot?.codex, snapshot?.agy).flatMap { it.history.take(4) }
        .sortedByDescending { it.resetAt }
    PearlCard {
        SectionTitle("近期重置")
        if (events.isEmpty()) Text("暂无重置记录", color = Muted)
        events.forEach { event ->
            Column(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                Text("${event.target.title} · ${event.resetAt.localLabel()}", color = Violet, fontWeight = FontWeight.Medium)
                Text(event.summaryZh)
                event.sourceUrl?.let { url ->
                    TextButton(onClick = { openWebLink(context, url) }) { Text("查看 X 原帖 ↗") }
                }
            }
        }
    }
}

@Composable
private fun SettingsCard(prefs: PrefsStore, preferences: ResetPreferences) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repository = remember(context) { ResetRepository(context) }
    var proxyDraft by rememberSaveable { mutableStateOf<String?>(null) }
    val value = proxyDraft ?: preferences.proxyUrl
    val valid = validProxyUrl(value.trim())
    PearlCard {
        SectionTitle("设置")
        CharacterNameSettings(preferences) { codexName, agyName ->
            repository.setCharacterNames(codexName, agyName)
        }
        RefreshIntervalSettings(preferences.intervalMinutes) { minutes ->
            repository.setInterval(minutes)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("额度重置提醒", Modifier.weight(1f))
            Switch(checked = preferences.notificationsEnabled, onCheckedChange = { enabled ->
                scope.launch { prefs.setNotifications(enabled) }
            })
        }
        OutlinedTextField(
            value = value, onValueChange = { proxyDraft = it },
            label = { Text("Cloudflare Worker 代理地址（可选）") },
            placeholder = { Text("https://example.workers.dev") },
            isError = !valid, singleLine = true, modifier = Modifier.fillMaxWidth(),
            supportingText = { if (!valid) Text("请输入不含参数或账号信息的 HTTPS 地址") },
        )
        TextButton(enabled = valid && value.trim().trimEnd('/') != preferences.proxyUrl, onClick = {
            scope.launch {
                prefs.setProxy(value)
                proxyDraft = null
                ResetPollWorker.refresh(context, replace = true)
            }
        }) { Text("保存代理地址") }
        QuotaSyncSettings(preferences, repository::setQuotaSync)
        Text("添加桌面小组件", fontWeight = FontWeight.Medium)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            val widgets = listOf(
                "4×2" to ResetWidget4x2Receiver::class.java,
                "4×1" to ResetWidget4x1Receiver::class.java,
                "2×2" to ResetWidget2x2Receiver::class.java,
            )
            for ((label, receiver) in widgets) {
                Button(onClick = {
                    if (!pinWidget(context, receiver)) {
                        Toast.makeText(context, "请长按桌面，在小组件列表中添加 ResetWatch", Toast.LENGTH_LONG).show()
                    }
                }) { Text(label) }
            }
        }
    }
}

@Composable
private fun QuotaSyncSettings(preferences: ResetPreferences, onSave: suspend (String, String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var urlDraft by rememberSaveable { mutableStateOf<String?>(null) }
    var tokenDraft by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val url = urlDraft ?: preferences.quotaSyncUrl
    val token = tokenDraft ?: preferences.quotaSyncToken
    val valid = validProxyUrl(url.trim())
    val changed = url.trim().trimEnd('/') != preferences.quotaSyncUrl ||
        (url.isNotBlank() && token.trim() != preferences.quotaSyncToken)

    SectionTitle("5h / 周剩余额度同步（可选）")
    Text("Windows 小组件会同步额度和重置时间，账号密钥保留在本机。",
        style = MaterialTheme.typography.bodySmall, color = Muted)
    OutlinedTextField(
        value = url, onValueChange = { urlDraft = it },
        label = { Text("Worker 地址") }, placeholder = { Text("https://example.workers.dev") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        supportingText = {
            Text(if (valid) "清空地址并保存可关闭同步" else "请输入不含参数或账号信息的 HTTPS 地址")
        },
        isError = !valid, enabled = !saving, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = token, onValueChange = { tokenDraft = it },
        label = { Text("同步令牌 (Token)") },
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        enabled = !saving, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    Button(enabled = !saving && valid && changed, onClick = {
        saving = true
        scope.launch {
            try {
                onSave(url, token)
                urlDraft = null
                tokenDraft = null
            } catch (_: IOException) {
                Toast.makeText(context, "无法保存额度同步设置，请重试", Toast.LENGTH_SHORT).show()
            } finally {
                saving = false
            }
        }
    }) { Text("保存额度同步设置") }
}

@Composable
private fun CharacterNameSettings(
    preferences: ResetPreferences,
    onSave: suspend (String, String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var codexDraft by rememberSaveable { mutableStateOf<String?>(null) }
    var agyDraft by rememberSaveable { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val codexName = codexDraft ?: preferences.codexName
    val agyName = agyDraft ?: preferences.agyName
    fun save(codex: String, agy: String) {
        saving = true
        scope.launch {
            try {
                onSave(codex, agy)
                codexDraft = null
                agyDraft = null
            } catch (_: IOException) {
                Toast.makeText(context, "无法保存角色称呼，请重试", Toast.LENGTH_SHORT).show()
            } finally {
                saving = false
            }
        }
    }

    Text("角色称呼（自称）", fontWeight = FontWeight.Medium)
    OutlinedTextField(
        value = codexName,
        onValueChange = { codexDraft = it.trimStart().limitCharacterName() },
        label = { Text("Codex") },
        placeholder = { Text(DEFAULT_CODEX_NAME) },
        enabled = !saving, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    OutlinedTextField(
        value = agyName,
        onValueChange = { agyDraft = it.trimStart().limitCharacterName() },
        label = { Text("AGY") },
        placeholder = { Text(DEFAULT_AGY_NAME) },
        enabled = !saving, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    Text("最多 $MAX_CHARACTER_NAME_LENGTH 个字符，留空时使用默认称呼。", style = MaterialTheme.typography.bodySmall, color = Muted)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
            enabled = !saving && (codexName != preferences.codexName || agyName != preferences.agyName),
            onClick = { save(codexName, agyName) },
        ) { Text("保存称呼") }
        TextButton(
            enabled = !saving && (codexName != DEFAULT_CODEX_NAME || agyName != DEFAULT_AGY_NAME ||
                preferences.codexName != DEFAULT_CODEX_NAME || preferences.agyName != DEFAULT_AGY_NAME),
            onClick = { save(DEFAULT_CODEX_NAME, DEFAULT_AGY_NAME) },
        ) { Text("恢复默认") }
    }
}

@Composable
private fun RefreshIntervalSettings(interval: Int, onSave: suspend (Int) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var draft by rememberSaveable { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    val value = draft ?: interval.toString()
    val customMinutes = value.toIntOrNull()?.takeIf { it in PrefsStore.POLL_INTERVAL_RANGE }
    fun save(minutes: Int) {
        saving = true
        scope.launch {
            try {
                onSave(minutes)
                draft = null
            } catch (_: IOException) {
                Toast.makeText(context, "无法保存刷新间隔，请重试", Toast.LENGTH_SHORT).show()
            } finally {
                saving = false
            }
        }
    }

    Text("刷新间隔", fontWeight = FontWeight.Medium)
    Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
        PrefsStore.POLL_INTERVAL_PRESETS.forEach { minutes ->
            FilterChip(
                selected = interval == minutes,
                label = { Text("${minutes}m") },
                enabled = !saving,
                onClick = { save(minutes) },
            )
        }
    }
    OutlinedTextField(
        value = value,
        onValueChange = { draft = it.filter { digit -> digit in '0'..'9' } },
        label = { Text("自定义间隔（15–720 分钟）") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        isError = customMinutes == null,
        supportingText = {
            Text(
                if (customMinutes == null) "请输入 15–720 之间的整数分钟数。"
                else "Android WorkManager 的后台定时任务最短间隔为 15 分钟，实际刷新时间由系统调度。",
            )
        },
        enabled = !saving, singleLine = true, modifier = Modifier.fillMaxWidth(),
    )
    Button(
        enabled = !saving && customMinutes != null && customMinutes != interval,
        onClick = { customMinutes?.let { save(it) } },
    ) { Text("应用间隔") }
}

@Composable
private fun SectionTitle(title: String) =
    Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Ink)

@Composable
private fun PearlCard(content: @Composable () -> Unit) {
    Card(
        Modifier.fillMaxWidth().heightIn(min = 56.dp),
        shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Pearl),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) { content() }
    }
}
