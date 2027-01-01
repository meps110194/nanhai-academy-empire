import { applyCheckpointDelta, checkpointTransfer, GAME_PROTOCOL_VERSION, AIR_SORTIE_SECONDS, BUILDING, BUILDING_NAMES, COUNTERS, ERAS, ERA_COST, ERA_TIME, FACTIONS, landRegionAt, MAPS, MECH_REPAIR_RATE, NUCLEAR_COUNTDOWN_SECONDS, NUCLEAR_FALLOUT_RADIUS, NUCLEAR_LETHAL_RADIUS, NUCLEAR_QUAKE_DURATION_SECONDS, NUCLEAR_SHOCK_DURATION, NUCLEAR_SHOCK_RADIUS, RESOURCE_NAMES, RTSGame, TECHNOLOGIES, TRAIN_TIME, UNIT, UNIT_NAMES, WORLD, loadReplay, wallLineSegments, type AIDifficulty, type BattleEvent, type BuildingState, type BuildingType, type Faction, type GameCheckpoint, type GameCheckpointDelta, type MapId, type Point, type Resource, type UnitType, type Team, type TechId, type UnitState, type TradeDeal } from './sim.ts'
import { RECONNECT_TIMEOUT_MS, RECONNECT_STATE_COPY, classifyRoomError, createActionDedup, createChatRateLimit, createSnapshotGuard, reconnectTimedOut, type ReconnectState } from './reconnect.ts'
import { CEASEFIRE_DURATIONS, CEASEFIRE_PROPOSAL_TIMEOUT_MS, ceasefireActiveCopy, ceasefireProposalAfterMemberLeft, ceasefireProposalCopy, createCeasefireProposal, normalizeCeasefireDuration, voteCeasefire, type CeasefireDuration, type CeasefireProposal } from './ceasefire.ts'
import { formatLobbyStage, inviteVisibilityCopy, validateRoomCode, type LobbySummaryInput } from './lobby.ts'
import { createPreJoinChatState, preJoinChatEnd, preJoinChatEndCopy, preJoinChatNoteActivity, preJoinChatOpened, PREJOIN_CHAT_MAX_MESSAGES, PREJOIN_CHAT_TIMEOUT_MS, sanitizePreJoinNickname, sanitizePreJoinText, type PreJoinChatEndReason, type PreJoinChatState } from './prejoin-chat.ts'
import { backgroundBatches, dedupeMatchFactions, missingBackgroundFactions, normalizeOpeningNickname, openingChoiceCopy, resolveInviteDisplayName, validateMidMatchInvite, validateOpeningChoice } from './opening.ts'
import { formatEraRequirements, nuclearUpgradeBlockerCopy, researchBlockerSummary } from './upgrade-requirements.ts'
import { actionLabel, actionSuccessMessage } from './action-feedback.ts'
import { nuclearEraStatus } from './nuclear-era-status.ts'
import { createActionButton, renderNuclearEraHud, selectionBarMarkup } from './hud.ts'
import { cameraMovementIntent, pinchState as createPinchState, pinchUpdate, screenPoint, touchExceededTapThreshold, touchPanDelta } from './input.ts'
import { chooseHandoffSuccessor, nextHandoffSuccessor, handoffCandidateTimedOut, handoffGuestsMatchRoster, validateHandoffMatchRecordConsent, validateHandoffRoster, type HandoffSeat } from './host-handoff.ts'
import { assessPublicRecord, isIdentifiableName, type PublicRecordSeat } from './public-record.ts'
import { giantMechFacingColumn, NUCLEAR_BLAST_DURATION_SECONDS, Renderer } from './render.ts'
import { GameAudio } from './audio.ts'
import { ACTIVE_GAME_ART_URL_BY_FILE, AIRCRAFT_CARRIER_ART, CORE_GAME_ART_URLS, EARLY_SEA_ATLAS_CELLS, ERA_HOUSE_ART, IMMEDIATE_FACTION_UNIT_ART_URLS, NUCLEAR_GAME_ART_URLS, SEA_AIR_ATLAS_CELLS, TECHNOLOGY_ART_URLS } from './art-manifest.ts'
import { preloadImageUrls } from './art-loader.ts'
import { V2Multiplayer, type V2LobbyPlayer, type V2LobbyMode } from './network.ts'
import { tutorialStepComplete } from './tutorial.ts'
import QRCode from 'qrcode'
import homeHeroPortraitUrl from '../assets/nanhai-home-hero-portrait-v1.webp'
import homeHeroLandscapeUrl from '../assets/nanhai-home-hero-landscape-v1.webp'
import christmasSceneUrl from '../assets/nanhai-christmas-surprise-v1.webp'
import './style.css'

const app=document.querySelector<HTMLDivElement>('#app')!
app.innerHTML=`<div id="game-root">
  <canvas id="world" aria-label="南海爭霸戰場"></canvas><div id="b2-aim-marker" class="hidden" aria-hidden="true"><i></i></div>
  <div id="air-raid-banner" class="air-raid-banner hidden" role="alert" aria-live="assertive"><strong>空襲警報</strong><span id="air-raid-copy">附近有敵機威脅，請疏散人員至防空洞</span></div><div id="nuclear-warning-banner" class="nuclear-warning-banner hidden" role="alert" aria-live="assertive"><strong>核彈來襲</strong><span id="nuclear-warning-copy">敵方 B-2 即將投彈</span><button id="nuclear-warning-focus" type="button" aria-label="移動畫面到核彈落點">定位</button></div><div id="ceasefire-banner" class="ceasefire-banner hidden" role="status" aria-live="polite"><strong>停戰中</strong><span></span></div><div id="top-hud" class="hud hidden"><div class="mark"><img src="${import.meta.env.BASE_URL}favicon.png" alt=""><b>南海爭霸</b><small>即時戰略</small></div><div id="resource-hud"></div><div class="top-actions"><span id="network-quality" class="network-quality hidden" role="status"></span><span id="population">人口 0 / 20</span><button id="battle-info-toggle" class="battle-info-toggle" type="button" aria-expanded="false" aria-controls="battle-info">戰況</button><button id="matchmaking-toggle" class="matchmaking-toggle" type="button">公開邀請</button><button id="sound" title="點擊啟用背景音樂與遊戲音效" aria-label="點擊啟用背景音樂與遊戲音效" data-audio-ready="false" aria-pressed="false">啟用聲音</button><button id="fullscreen" title="切換全螢幕">全螢幕</button><button id="menu-button" type="button" title="開啟戰場選單" aria-label="開啟戰場選單" aria-haspopup="dialog" aria-controls="pause" aria-expanded="false">選單</button></div></div>
  <div id="bottom-hud" class="hud hidden"><div class="selection-panel"><div class="label">目前選取</div><div id="selection-art"></div><strong id="selection-name">未選取</strong><small id="selection-detail">左鍵選取 · 右鍵下令</small><button id="clear-selection" class="clear-selection hidden" type="button" aria-label="取消選取" title="取消選取，不會下達移動命令">取消選取</button><button id="b2-takeoff" class="b2-nuclear-target hidden" type="button">起飛</button><button id="b2-nuclear-target" class="b2-nuclear-target hidden" type="button" aria-pressed="false" title="開啟後左鍵點地面指定核彈爆心；右鍵仍是飛行航點">核打擊</button><div id="behavior-controls" class="behavior-controls hidden"><button data-behavior="attack" title="主動搜尋並追擊附近敵軍">攻擊</button><button data-behavior="defense" title="守住目前位置，只在防區內接敵">防禦</button><button data-behavior="patrol" title="右鍵指定巡邏路線終點">巡邏</button><button data-demolish-mode title="拓荒者或作戰部隊可拆除己方建築；主城不能拆除">拆除</button></div><div id="selection-bars"></div></div><div class="command-panel"><div id="command-context" class="command-context">選取建築或部隊，查看可用操作</div><div class="command-tabs" role="tablist" aria-label="指令分類"><button class="tab active" data-tab="build" role="tab" aria-selected="true">建造</button><button class="tab" data-tab="train" role="tab" aria-selected="false">訓練</button><button class="tab" data-tab="era" role="tab" aria-selected="false">時代</button><button class="tab" data-tab="research" role="tab" aria-selected="false">研究</button><button class="tab" data-tab="market" role="tab" aria-selected="false">市場</button></div><div id="command-grid"></div></div><div class="info-panel"><span class="label">戰況</span><strong id="era-label">拓荒時代</strong><small id="nuclear-era-hud-status" class="nuclear-era-hud-status hidden"></small><button id="nuclear-era-open" class="nuclear-era-open hidden" type="button">查看核能解鎖</button><small id="nuclear-stock-hud-status" class="nuclear-stock-hud-status hidden"></small><small id="time-label">00:00</small><div id="battle-info">建立經濟，發展軍隊，摧毀對手主城。</div><button id="battle-log-toggle" type="button" aria-live="polite" aria-expanded="false" aria-controls="battle-message-log">即時戰況</button><div id="battle-message-log" class="hidden" role="log" aria-live="polite" aria-label="最近操作與戰況訊息"></div></div></div>
  <div id="map-help" aria-label="地圖操作提示">右鍵短按下令、右鍵或中鍵拖曳平移 · 滾輪平滑縮放 · 滑鼠移到畫面邊緣可自動平移</div><button id="map-help-toggle" class="hidden" type="button" aria-label="顯示地圖操作提示" aria-controls="map-help" aria-expanded="false">?</button><div id="hint" class="hidden"></div><div id="toast" class="hidden" role="status" aria-live="polite"></div>
  <div id="intro" class="overlay intro-screen"><div class="intro-layout"><div class="intro-art"><picture><source media="(max-width: 920px) and (orientation: portrait)" srcset="${homeHeroPortraitUrl}"><img src="${homeHeroLandscapeUrl}" alt="南海爭霸主視覺：古代與現代將領、艦隊和空軍在海岸戰場交鋒" decoding="async" fetchpriority="high"></picture></div><div class="intro-panel"><h1 class="intro-title-accessible">南海爭霸</h1><span class="overline">築城拓土・逐鹿南海</span><button id="christmas-easter-trigger" class="christmas-easter-trigger hidden" type="button" aria-label="開啟聖誕驚喜" title="有一份南海聖誕補給等你發現">✦</button><p>拓荒、築城、征戰。集結陸海空三軍，奪取資源與領土，摧毀對手主城。</p><div class="faction-heading">選擇你的勢力</div><div id="faction-options"></div><label class="nickname-choice" for="player-nickname">主堡顯示名稱<input id="player-nickname" maxlength="16" autocomplete="nickname" enterkeyhint="done" placeholder="輸入你的暱稱（最多 16 字）"></label><div class="opening-choice"><label class="public-invite-choice" for="open-public-invite"><input id="open-public-invite" type="checkbox">公開邀戰：建立房間後自動公開邀請</label><small id="opening-choice-summary" role="status">稱呼：未填（戰場上顯示「玩家」） · 公開邀戰：不公開，只和拿到房號的朋友玩</small><small>公開後首頁會顯示房號與你的稱呼；沒有稱呼的對局不會留下公開戰績。</small></div><label class="mode-choice">戰場地圖<select id="map-choice"><option value="strait">海峽</option><option value="lowland">大陸</option><option value="isles">群島</option></select></label><label class="mode-choice">單人戰局<select id="match-size"><option value="2">1v1 對抗 AI</option><option value="4">四方混戰（你＋3 AI）</option></select></label><label class="mode-choice">AI 難度<select id="ai-difficulty"><option value="easy" selected>容易</option><option value="standard">標準</option><option value="hard">困難</option></select></label><label class="mode-choice nuclear-era-choice"><input id="nuclear-era-enabled" type="checkbox" checked>核能時代規則（預設開啟，可關閉）</label><label class="mode-choice">多人隊伍<select id="team-mode"><option value="ffa">自由混戰</option><option value="2v2">2v2 聯盟</option></select></label><div class="intro-audio"><button id="intro-sound" class="gold-button secondary-button" type="button" aria-pressed="false">試聽戰鬥音效並啟用聲音</button><small>點擊後會依序播放刀劍、弓箭與馬蹄聲；瀏覽器需先由玩家點擊才能播放。</small></div><section class="audio-settings intro-audio-settings" aria-label="本機音樂與音效設定"><small class="audio-local-note">只影響這部裝置；不會更改房間其他玩家的聲音。</small><label class="audio-toggle" for="intro-music-enabled">背景音樂<input id="intro-music-enabled" type="checkbox" aria-label="開啟背景音樂"></label><label class="audio-toggle" for="intro-sfx-enabled">戰鬥音效<input id="intro-sfx-enabled" type="checkbox" aria-label="開啟戰鬥音效"></label><label for="intro-music-volume">音樂音量 <output id="intro-music-volume-value"></output></label><input id="intro-music-volume" type="range" min="0" max="100" aria-label="背景音樂音量"><label for="intro-sfx-volume">音效音量 <output id="intro-sfx-volume-value"></output></label><input id="intro-sfx-volume" type="range" min="0" max="100" aria-label="戰鬥音效音量"></section><div class="intro-actions"><button id="play" class="gold-button">單人對抗 AI <span>→</span></button><button id="tutorial-start" class="gold-button secondary-button">實戰教學</button></div><div class="network-panel"><div class="network-heading">步驟 1 · 建立或加入真人房間</div><div id="lobby-stage" class="lobby-stage" role="status" aria-live="polite">步驟 1 · 還沒建立房間。下一步：選「建立真人房間」，或輸入朋友分享的 6 碼房號加入；也可以直接從下方公開邀請加入。</div><div id="network-status" class="network-status" role="status" aria-live="polite">請選擇「建立真人房間」或「加入真人房間」。</div><div class="network-choice"><button id="create-room" class="gold-button">建立真人房間</button><button id="join-room-open" class="gold-button secondary-button">加入真人房間</button></div><div id="join-room-panel" class="join-room-panel hidden"><label for="room-code">步驟 2 · 加入房間：輸入朋友分享的房間代碼</label><input id="room-code" maxlength="200" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="六位房間代碼" aria-label="房間代碼"><div class="join-actions"><button id="join-room" class="gold-button">加入房間</button><button id="cancel-join-room" class="gold-button secondary-button">返回</button></div></div><div id="room-share" class="room-share hidden"><span>步驟 2 · 分享房號：把這組代碼傳給朋友</span><strong id="room-share-code"></strong><div id="invite-visibility" class="invite-visibility">邀請未公開：只有拿到房號的朋友能加入。</div><label for="invite-nickname">公開邀請顯示名稱（公開後才會顯示）<input id="invite-nickname" maxlength="24" placeholder="姓名或匿稱（可留空）"></label><button id="copy-room-code" class="gold-button secondary-button">複製房間代碼</button><button id="copy-room-link" class="gold-button secondary-button">複製加入連結</button><button id="share-room-link" class="gold-button secondary-button hidden">分享連結…</button><div class="room-link-preview"><a id="room-share-link" href="#join=">加入連結</a><input id="room-share-url-copy" type="text" readonly aria-label="加入連結，可手動複製"><canvas id="room-qr" width="160" height="160" aria-label="掃描 QR Code 加入此房間"></canvas></div><button id="publish-invite" class="gold-button secondary-button">公開邀請</button><button id="play-ai-while-waiting" class="gold-button">先玩 AI，邀請繼續等待</button><small>朋友按「加入真人房間」輸入此代碼即可加入。請保持房間頁面開啟。公開後，邀請碼與你填寫的稱呼會顯示在首頁 30 分鐘。</small></div><div id="public-invites" class="public-invites"><div class="public-invite-heading"><strong>或從公開邀請加入</strong><button id="refresh-invites" class="gold-button secondary-button">重新整理</button></div><div id="public-invite-list" role="list" aria-label="目前可加入的公開邀請"></div><small>每 8 秒自動更新；房間開戰、房主離開或 30 分鐘後會自動下架。</small></div><div class="public-match-panel"><small>公開邀請戰局結束後，只有提供可公開辨識名稱、且加入時邀請為公開狀態的參賽者，才會保留公開戰績；匿名參賽的對局不留公開紀錄。勾選後同意顯示網路估算城市（不讀 GPS）。</small><label class="share-city-choice"><input id="share-city" type="checkbox" checked>同意在公開戰績顯示網路估算城市（不讀 GPS，可取消勾選）</label><div class="history-heading"><strong>南海風雲錄</strong><small>最近十場公開邀請戰績</small></div><div id="public-match-list" role="list" aria-label="南海風雲錄，最近十場公開戰績"></div></div><button id="ready-online" class="gold-button hidden">準備開戰</button><button id="start-online" class="gold-button hidden" disabled>開始多人戰局</button><div id="room-roster" class="room-roster hidden" role="list" aria-label="房間席位狀態"></div><div class="network-guide"><strong>真人玩家直接連線</strong>：建立房間的一方負責模擬戰局，其他玩家輸入分享代碼加入；不需要建立遊戲帳號。</div></div><div class="intro-foot">單人支援四方 AI 混戰；多人可選 FFA、2v2、3v3 或 4v4。</div></div></div></div>
  <div id="christmas-surprise" class="overlay christmas-surprise hidden" role="dialog" aria-modal="true" aria-labelledby="christmas-title" aria-describedby="christmas-copy"><div class="christmas-card"><button id="christmas-close" class="christmas-close" type="button" aria-label="關閉聖誕驚喜">×</button><span class="christmas-kicker">南海節慶彩蛋 · 平安夜補給艇</span><h2 id="christmas-title">聖誕補給，平安抵達！</h2><p id="christmas-copy">來自北方的補給艇趁著平安夜，把禮物送到南海。願你的下一場戰役有好隊友、好戰術，也有一點好運。</p><div class="christmas-art-frame"><img class="christmas-scene" src="${christmasSceneUrl}" alt="滿載禮物的聖誕補給船，航向亮著燈的南海小島" role="img"><div class="christmas-snow" aria-hidden="true"></div><span class="christmas-arrival-chip">補給艇已抵達南海</span></div><div class="christmas-gift-list" aria-label="聖誕驚喜內容"><div><span aria-hidden="true">🎁</span><strong>節日補給</strong><small>禮物滿載，平安送達</small></div><div><span aria-hidden="true">🏝️</span><strong>南海點燈</strong><small>小島亮起團圓燈火</small></div><div><span aria-hidden="true">✨</span><strong>護航祝福</strong><small>祝你遇見可靠隊友</small></div></div><button id="christmas-open-gift" class="christmas-open-gift" type="button" aria-expanded="false">打開船上的禮物</button><div id="christmas-gift-note" class="christmas-gift-note hidden" role="status"><strong>給指揮官的一封信</strong><span>願每一次出航都能平安靠岸，每一場戰役都能遇到並肩作戰的夥伴。聖誕快樂！</span></div><div class="christmas-message">🎁 禮物裡沒有額外兵力，只有滿滿的節日祝福。 🎄</div><button id="christmas-accept" class="gold-button" type="button">收下祝福，返回大廳</button></div></div>
  <div id="tutorial-overlay" class="overlay hidden" role="dialog" aria-modal="false" aria-labelledby="tutorial-title"><div class="result-card tutorial-card"><span id="tutorial-progress">實戰教學 1 / 11</span><h2 id="tutorial-title"></h2><p id="tutorial-copy"></p><div class="tutorial-actions"><button id="tutorial-back" class="gold-button secondary-button">上一步</button><button id="tutorial-attack-move" class="gold-button secondary-button hidden" type="button" aria-pressed="false">指定攻擊移動</button><button id="tutorial-next" class="gold-button" disabled>下一步</button><button id="tutorial-easy-practice" class="gold-button hidden" type="button">開始容易 AI 練習</button><button id="tutorial-close" class="gold-button secondary-button">結束教學</button></div></div></div>
  <div id="result" class="overlay hidden"><div class="result-card"><span id="result-kicker">戰役結束</span><h2 id="result-title"></h2><p id="result-copy"></p><div class="result-actions"><button id="again" class="gold-button">再戰一局</button><button id="return-main-menu" class="gold-button secondary-button">返回主畫面</button></div></div></div>
  <div id="pause" class="overlay hidden"><div class="pause-card"><h2>戰場選單</h2><p>方向鍵或 W／S／Q／D 移動視角；按住滑鼠右鍵或中鍵拖曳可平移，短按右鍵移動／採集／攻擊，滾輪縮放，左鍵選取或框選（Shift+點選可加入／取消單一單位，框選中按 Esc 或右鍵取消）；按住 Shift 再右鍵可攻擊移動，部隊會沿途交戰並繼續前進。運輸船靠岸後，選陸軍右鍵點船登船；選船右鍵點陸地卸載（最多四名）。A 全選軍隊，P 再右鍵設定巡邏路線的另一端，G 再右鍵指定守衛位置，Ctrl／⌘+1–4 設編隊，1–4 呼叫編隊。選取部隊後在左下角小地圖按右鍵，可直接下令移動到該處（Shift+右鍵攻擊移動，巡邏／守衛待命時右鍵小地圖設定位置；選生產建築右鍵小地圖設定集合點）。選單下方「返回戰場」只關閉選單；「投降」會先確認，送出後無法取消，聯盟投降整隊主城倒下，重播或已分出勝負時不能投降；「結束戰局並返回主畫面」會先確認，未儲存進度會遺失，房主離開會結束房間。</p><div class="audio-settings"><label for="music-volume">背景音樂 <output id="music-volume-value"></output></label><input id="music-volume" type="range" min="0" max="100" aria-label="背景音樂音量"><label for="sfx-volume">戰鬥音效 <output id="sfx-volume-value"></output></label><input id="sfx-volume" type="range" min="0" max="100" aria-label="戰鬥音效音量"></div><button id="preview-naval-audio" class="gold-button" type="button">試聽海戰音效（開炮與命中）</button><div class="checkpoint-actions"><button id="save-checkpoint" class="gold-button">儲存戰局</button><button id="load-checkpoint" class="gold-button">載入戰局</button><button id="export-replay" class="gold-button">匯出重播</button><button id="choose-replay" class="gold-button">載入重播</button><input id="replay-file" class="hidden" type="file" accept="application/json,.json"></div><button id="reconnect" class="gold-button hidden">重新連線並還原戰局</button><button id="surrender" class="gold-button surrender-button">投降</button><button id="resume" class="gold-button">返回戰場</button><button id="leave-match" class="gold-button secondary-button">結束戰局並返回主畫面</button></div></div>
</div>
  <div id="challenge-prompt" class="overlay hidden" role="dialog" aria-modal="true" aria-labelledby="challenge-title" aria-describedby="challenge-copy"><div class="result-card challenge-card"><span>公開邀請</span><h2 id="challenge-title">有人應邀挑戰</h2><p id="challenge-copy"></p><p>為了公平，選擇應戰後會結束目前 AI 戰局，並從全新 1 對 1 戰局開始；對話框開啟時 AI 戰局不會暫停，請儘快決定。</p><div class="result-actions"><button id="accept-challenge" class="gold-button" title="應戰：結束目前 AI 戰局（未儲存進度遺失），鎖定房間並下架公開邀請，重新開始公平 1 對 1 真人對戰">結束 AI 戰局，開始真人對戰</button><button id="decline-challenge" class="gold-button secondary-button" title="婉拒：繼續目前 AI 戰局，公開邀請保持開啟；這位應邀玩家會被請離，想再應戰需重新從邀請加入">繼續和 AI 玩，邀請保持開啟</button></div></div></div>`
const introPanel=document.querySelector<HTMLElement>('.intro-panel')!
const mapSettings=document.createElement('details');mapSettings.id='intro-map-settings';mapSettings.className='intro-map-settings'
const mapSummary=document.createElement('summary');mapSummary.textContent='選擇戰場地圖';mapSettings.append(mapSummary)
const advancedSettings=document.createElement('details');advancedSettings.id='intro-advanced-settings';advancedSettings.className='intro-advanced-settings'
const advancedSummary=document.createElement('summary');advancedSummary.textContent='多人／進階設定';advancedSettings.append(advancedSummary)
introPanel.querySelector('.intro-actions')!.after(mapSettings,advancedSettings)
for(const selector of ['#map-choice']){
  const control=introPanel.querySelector<HTMLElement>(selector)
  const section=control?.matches('select,input')?control.closest('label'):control
  if(section)mapSettings.append(section)
}
for(const selector of ['.nickname-choice','.opening-choice','#match-size','#ai-difficulty','#team-mode','.nuclear-era-choice','.intro-audio','.intro-audio-settings','.network-panel','.intro-foot']){
  const control=introPanel.querySelector<HTMLElement>(selector)
  const section=control?.matches('select,input')?control.closest('label'):control
  if(section)advancedSettings.append(section)
}
const eraTimeHud=document.createElement('div');eraTimeHud.id='era-time-hud';eraTimeHud.setAttribute('role','group');eraTimeHud.setAttribute('aria-label','目前時代與戰局時間')
const eraLabel=document.getElementById('era-label')!,eraTimeSeparator=document.createElement('span'),timeLabel=document.getElementById('time-label')!
eraTimeSeparator.setAttribute('aria-hidden','true');eraTimeSeparator.textContent='·';eraTimeHud.append(eraLabel,eraTimeSeparator,timeLabel)
document.getElementById('top-hud')!.insertBefore(eraTimeHud,document.querySelector('#top-hud .top-actions'))
const nuclearEraHelp=document.createElement('small');nuclearEraHelp.id='nuclear-era-help';nuclearEraHelp.className='nuclear-era-help';document.querySelector('.nuclear-era-choice')?.after(nuclearEraHelp);document.getElementById('nuclear-era-enabled')?.setAttribute('aria-describedby','nuclear-era-help')
const updateNuclearEraHelp=(enabled:boolean)=>{
  nuclearEraHelp.textContent=enabled
    ?`本局已開啟核能時代規則，代表可逐級升到第五時代；先完成新能源時代，再支付 ${ERA_COST[4].food} 食物、${ERA_COST[4].stone} 石材、${ERA_COST[4].metal} 金屬、${ERA_COST[4].fuel} 能源並完成升級。能源可在現代時代採集燃料，或研發「再生能源」建造風力發電站。`
    :'核能時代規則已關閉：新戰局只開放前四個時代。若已開戰，請返回主畫面重新開始，並在「多人／進階設定」開啟核能規則。'
}
updateNuclearEraHelp(true)

function isTaipeiChristmasSeason(date:Date){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',month:'numeric',day:'numeric'}).formatToParts(date)
  const month=Number(parts.find(part=>part.type==='month')?.value)
  return month===12
}
const christmasSurprise=document.getElementById('christmas-surprise')!
const christmasTrigger=document.getElementById('christmas-easter-trigger') as HTMLButtonElement
const christmasParams=new URLSearchParams(location.search)
const christmasOverride=import.meta.env.DEV?christmasParams.get('test-christmas'):null
const christmasDateOverride=import.meta.env.DEV?christmasParams.get('test-christmas-date'):null
const christmasDate=christmasDateOverride&&/^\d{4}-\d{2}-\d{2}$/.test(christmasDateOverride)?new Date(`${christmasDateOverride}T12:00:00+08:00`):new Date()
const christmasActive=christmasOverride===null?isTaipeiChristmasSeason(christmasDate):christmasOverride!=='off'
document.body.classList.toggle('christmas-season',christmasActive)
christmasTrigger.classList.toggle('hidden',!christmasActive)
let christmasReturnFocus:HTMLElement|null=null
function closeChristmasSurprise(){christmasSurprise.classList.add('hidden');christmasReturnFocus?.focus();christmasReturnFocus=null}
function openChristmasSurprise(){if(!christmasActive)return;christmasReturnFocus=christmasTrigger;christmasSurprise.classList.remove('hidden');document.getElementById('christmas-accept')?.focus()}
document.querySelector('.christmas-kicker')!.textContent='南海節慶特別任務 · 聖誕補給艇'
document.getElementById('christmas-copy')!.textContent='今晚，一艘滿載禮物的補給艇穿過南海，把島上的燈火一盞盞點亮。這份驚喜，留給每一位守護群島的指揮官。'
christmasTrigger.addEventListener('click',openChristmasSurprise)
document.getElementById('christmas-close')!.addEventListener('click',closeChristmasSurprise)
document.getElementById('christmas-accept')!.addEventListener('click',closeChristmasSurprise)
const christmasOpenGift=document.getElementById('christmas-open-gift') as HTMLButtonElement,christmasGiftNote=document.getElementById('christmas-gift-note')!
christmasOpenGift.addEventListener('click',()=>{christmasGiftNote.classList.remove('hidden');christmasOpenGift.setAttribute('aria-expanded','true');christmasOpenGift.textContent='祝福已拆開'})
christmasSurprise.addEventListener('click',event=>{if(event.target===christmasSurprise)closeChristmasSurprise()})
christmasSurprise.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeChristmasSurprise();return}if(event.key==='Tab'){const first=document.getElementById('christmas-close')!,last=document.getElementById('christmas-accept')!;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}})

const chatDock=document.createElement('aside');chatDock.id='chat-dock';chatDock.className='chat-dock hidden';chatDock.innerHTML='<button id="chat-toggle" class="gold-button secondary-button" type="button" aria-expanded="false">聊天室</button><div id="chat-notice" class="chat-notice hidden" role="status" aria-live="polite"><span id="chat-notice-copy"></span><button id="chat-notice-view" type="button">查看</button><button id="chat-notice-dismiss" type="button" aria-label="關閉聊天通知">×</button></div><div id="chat-panel" class="chat-panel hidden"><div class="chat-heading">房間文字聊天</div><div id="chat-log" class="chat-log" role="log" aria-live="off"></div><form id="chat-form" class="chat-form"><select id="chat-recipient" aria-label="聊天收件對象"><option value="all">所有真人玩家</option></select><input id="chat-input" maxlength="240" autocomplete="off" enterkeyhint="send" aria-label="輸入聊天訊息" placeholder="輸入訊息…"><button class="gold-button" type="submit">送出</button></form></div>'
document.getElementById('game-root')!.append(chatDock)
// v1.813（A-22）：加入前洽談面板。訪客在佔席位之前先在這裡和房主聊聊，
// 接受後才真正加入；房主也在同一個面板回覆。平時放在公開邀請清單下方，
// 房主在 AI 等候戰局中收到洽談時移到戰場畫面內。
const preJoinPanel=document.createElement('aside');preJoinPanel.id='prejoin-chat-panel';preJoinPanel.className='prejoin-chat-panel hidden';preJoinPanel.innerHTML='<div class="chat-heading" id="prejoin-chat-heading">公開邀請洽談</div><div id="prejoin-chat-status" class="prejoin-chat-status" role="status"></div><div id="prejoin-chat-log" class="chat-log" role="log" aria-live="polite"></div><form id="prejoin-chat-form" class="chat-form"><input id="prejoin-chat-input" maxlength="240" autocomplete="off" enterkeyhint="send" aria-label="輸入洽談訊息" placeholder="先聊聊，再決定是否應戰…"><button class="gold-button" type="submit">送出</button></form><div class="prejoin-chat-actions"><button id="prejoin-chat-accept" class="gold-button" type="button">接受邀請並加入</button><button id="prejoin-chat-leave" class="gold-button secondary-button" type="button">離開洽談</button><button id="prejoin-chat-end" class="gold-button secondary-button hidden" type="button">結束洽談</button><button id="prejoin-chat-mute" class="gold-button secondary-button" type="button" aria-pressed="false">靜音對方</button><label for="prejoin-chat-report-category">檢舉原因<select id="prejoin-chat-report-category"><option value="harassment">騷擾或威脅</option><option value="spam">垃圾訊息</option><option value="other">其他不當內容</option></select></label><button id="prejoin-chat-report" class="gold-button secondary-button" type="button">檢舉此對話</button></div><small class="prejoin-chat-note">洽談不會佔用房間席位；可靜音對方或檢舉不當內容。5 分鐘沒有訊息會自動結束。接受後才真正加入房間。</small>'
document.getElementById('public-invites')!.append(preJoinPanel)
let unreadChat=0,chatNoticeTimer=0
const mutedChatSeats=new Map<string,Set<number>>(),chatBodies=new WeakMap<HTMLElement,string>()
type ChatPacket={type:'chat';messageId:string;nickname:string;team:number;text:string;toTeam?:number;recipientCount?:number}
type ChatDelivery={packet:ChatPacket;total:number;targets:Set<number>;acked:Set<number>;sourcePeerId?:string;timer:number}
type CompletedChatDelivery={sourcePeerId:string;team:number;text:string;toTeam?:number;delivered:number;total:number}
const seenChatMessages=new Set<string>(),chatDeliveries=new Map<string,ChatDelivery>(),completedChatDeliveries=new Map<string,CompletedChatDelivery>(),authorityChatAcks=new Map<string,Set<number>>()
let chatMessageSequence=0
const bottomHud=document.getElementById('bottom-hud')!
function updateChatHudClearance(){const height=bottomHud.getBoundingClientRect().height;if(height>0)chatDock.style.setProperty('--chat-bottom-clearance',`${Math.ceil(height+12)}px`);document.documentElement.style.setProperty('--bottom-hud-height',`${Math.ceil(height)}px`)}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(updateChatHudClearance).observe(bottomHud)
window.addEventListener('resize',updateChatHudClearance)

const canvas=document.querySelector<HTMLCanvasElement>('#world')!
const bootLoading=document.getElementById('boot-loading')
const mapHelp=document.getElementById('map-help')!
const mapHelpToggle=document.getElementById('map-help-toggle') as HTMLButtonElement
const touchControls='ontouchstart'in window||navigator.maxTouchPoints>0
if(touchControls)mapHelp.textContent='點選單位後點地面下令 · 拖曳平移 · 雙指縮放 · 雙擊同兵種全選'
// 第 88 輪：地圖操作提示資訊正確化（只改 main.ts，不新增按鈕）。
// 原本「?」按鈕只有顯示／收合的朗讀名稱、沒有停留說明，看不出
// 提示內容是什麼、開局約 10 秒後會自動收合、收合後按「?」可再
// 顯示；提示本身也沒有停留／朗讀全文。本輪補齊同步說明，
// 觸控與滑鼠版文案分開寫，全部本機顯示文字。
function syncMapHelpInfo(expanded:boolean){
  const copy=mapHelp.textContent||''
  mapHelp.title=`地圖操作提示：${copy}。開局約 10 秒後自動收合，收合後按「?」可再顯示，不影響戰局。`
  mapHelp.setAttribute('aria-label',mapHelp.title)
  mapHelpToggle.setAttribute('aria-expanded',String(expanded))
  const label=expanded?`收合地圖操作提示：目前顯示「${copy}」；收合後按「?」可再顯示，不影響戰局`:`顯示地圖操作提示：${copy}。開局約 10 秒後會自動收合，收合不影響戰局`
  mapHelpToggle.title=label
  mapHelpToggle.setAttribute('aria-label',label)
}
syncMapHelpInfo(true)
let mapHelpCollapseTimer=0
function scheduleMapHelpCollapse(){window.clearTimeout(mapHelpCollapseTimer);mapHelpCollapseTimer=window.setTimeout(()=>{mapHelp.classList.add('map-help-collapsed');mapHelpToggle.classList.remove('hidden');syncMapHelpInfo(false)},10_000)}
mapHelpToggle.addEventListener('click',()=>{
  const expanded=mapHelpToggle.getAttribute('aria-expanded')==='true'
  mapHelp.classList.toggle('map-help-collapsed',expanded)
  syncMapHelpInfo(!expanded)
})
const renderer=new Renderer(canvas,true)
document.getElementById('nuclear-warning-focus')!.addEventListener('click',()=>{const threat=game?.units.filter(unit=>unit.type==='b2'&&unit.nuclearTargetTeam!==undefined&&game!.isAlly(playerTeam,unit.nuclearTargetTeam)&&(unit.nuclearStrikeOrder===true||unit.nuclearCountdown!==undefined&&unit.nuclearCountdown>0)).sort((a,b)=>(a.nuclearCountdown??Infinity)-(b.nuclearCountdown??Infinity)||a.id-b.id)[0];if(threat){const point=threat.nuclearCountdown!==undefined?threat.nuclearAim??threat:threat;renderer.center(point.x,point.y)}})
const artLoading=document.createElement('div');artLoading.id='art-loading';artLoading.className='';artLoading.setAttribute('role','status');artLoading.innerHTML='<strong>先鋒部隊集結中</strong><progress max="100" value="0"></progress><output>戰備整備中</output><small>各方將領正集結兵力，戰場即將開放。</small><button id="art-retry" type="button" hidden>重新集結</button>';document.getElementById('game-root')!.append(artLoading)
const bootProgress=bootLoading?.querySelector('progress') as HTMLProgressElement|null
const bootProgressLabel=bootLoading?.querySelector('output') as HTMLOutputElement|null
const bootStatus=bootLoading?.querySelector('small') as HTMLElement|null
const bootRetryButton=bootLoading?.querySelector<HTMLButtonElement>('#boot-retry')
let artLoaded=false,failedArtUrls:string[]=[],failedArtStage:'menu'|'priority'|'battlefield'|'deferred'|'background'|'lazy'='battlefield',artPreload:Promise<boolean>=Promise.resolve(false),immediateFactionArtLoad:Promise<boolean>|null=null
let pendingBackgroundArtStart:((factions?:readonly Faction[],nuclearEnabled?:boolean,retry?:boolean)=>void)|null=null,backgroundArtInFlight=false,backgroundWorldArtStarted=false,backgroundNuclearArtStarted=false,backgroundArtRetryTimer:number|null=null,backgroundArtRetryCount=0
const backgroundUnitArtFactions=new Set<Faction>()
let pendingBackgroundArtRequest:{factions:readonly Faction[];nuclearEnabled:boolean}|null=null
let earlySeaAirArtLoad:Promise<boolean>|null=null
const loadedImmediateFactionArtUrls=new Set<string>()
const lazyArtFailures=new Set<string>()
let pendingStart:{checkpoint:GameCheckpoint;message:string;gateId?:string;roundId:number}|null=null
let pendingArtGatedMatch:{count:number;aiTeams:Team[]}|null=null,waitingForArtGatedMatch=false
const artProgress=artLoading.querySelector('progress') as HTMLProgressElement
const artProgressLabel=artLoading.querySelector('output') as HTMLOutputElement
const artStatus=artLoading.querySelector('small') as HTMLElement
const artRetryButton=artLoading.querySelector('#art-retry') as HTMLButtonElement
renderer.onLazyArtFailed=url=>{
  lazyArtFailures.add(url)
  failedArtUrls=[...new Set([...failedArtUrls,url])]
  failedArtStage='lazy'
  artRetryButton.hidden=true;artLoading.classList.remove('art-background-error','art-priority-loading');artLoading.classList.add('hidden')
  scheduleBackgroundArtRetry()
}
renderer.onLazyArtLoaded=url=>{
  lazyArtFailures.delete(url);failedArtUrls=failedArtUrls.filter(failed=>failed!==url)
  if(!lazyArtFailures.size&&failedArtStage==='lazy'&&!failedArtUrls.length){artRetryButton.hidden=true;artLoading.classList.remove('art-background-error');artLoading.classList.add('hidden')}
}
function scheduleBackgroundArtRetry(){
  if(backgroundArtRetryTimer!==null||backgroundArtRetryCount>=4)return
  backgroundArtRetryCount++
  backgroundArtRetryTimer=window.setTimeout(()=>{backgroundArtRetryTimer=null;pendingBackgroundArtStart?.(game?.factions??[chosen],nuclearEraEnabled,true)},Math.min(12000,1500*backgroundArtRetryCount))
}
async function loadGameArt(urls:readonly string[],stage:'menu'|'priority'|'battlefield'|'deferred'|'background',existingImages?:ReadonlyMap<string,HTMLImageElement>,progressRange:{start:number;end:number}={start:0,end:100},requestPriority:'high'|'low'=stage==='background'||stage==='deferred'?'low':'high'){
  const progressTitle=stage==='menu'?'將領入列':'先鋒集結'
  if(stage!=='background'&&stage!=='deferred'&&bootLoading&&!bootLoading.hasAttribute('hidden')){bootProgress!.max=100;bootProgress!.value=0;bootProgressLabel!.value=`${progressTitle}中… 0%（0／${urls.length} 張）`;bootProgress!.setAttribute('aria-valuetext',bootProgressLabel!.value);bootStatus!.textContent='各方將領正集結兵力，先行部隊即將出發。'}
  if(stage!=='deferred'&&stage!=='background'){artRetryButton.hidden=true;artLoading.classList.remove('art-background-error');artStatus.textContent=stage==='menu'?'各方將領正在入列…':'先鋒部隊正在集結…';artLoading.querySelector('strong')!.textContent=stage==='menu'?'將領入列中':'先鋒部隊集結中';artProgress.max=100;artProgress.value=0;artProgressLabel.value=`${progressTitle}中… 0%（0／${urls.length} 張）`;artProgress.setAttribute('aria-valuetext',artProgressLabel.value)}
  // 第 77 輪：載入畫面資訊正確化。進度寫百分比與張數，等待太久寫已等待
  // 秒數與單張逾時規則，失敗寫失敗張數與離線／連線建議；只改顯示文字，
  // 不改載入順序、逾時與同步格式。
  const loadStartedAt=performance.now()
  const visibleStage=stage!=='deferred'&&stage!=='background'
  const slowLoadTimer=visibleStage?window.setInterval(()=>{const waited=Math.floor((performance.now()-loadStartedAt)/1000);if(waited<5)return;const slowText=`已等待 ${waited} 秒，網路可能較慢；單張圖片最多等待約 20 秒，逾時會算載入失敗，之後可按「重新集結」再試。`;artStatus.textContent=slowText;if(bootLoading&&!bootLoading.hasAttribute('hidden'))bootStatus!.textContent=slowText},1000):0
  const results=await preloadImageUrls(urls,url=>{
    const image=existingImages?.get(url)??new Image()
    // Keep browser request scheduling aligned with the loading stages: menu
    // and first-frame art must not compete equally with optional background art.
    image.fetchPriority=requestPriority
    return image
  },(completed,total,url,loaded)=>{
    if(stage!=='deferred'&&stage!=='background'){const local=total?completed/total:0,percent=Math.min(99,progressRange.start+local*(progressRange.end-progressRange.start)),detail=`${progressTitle}中… ${Math.floor(percent)}%（${completed}／${total} 張）`;artProgress.value=percent;artProgressLabel.value=detail;artProgress.setAttribute('aria-valuetext',detail);if(bootLoading&&!bootLoading.hasAttribute('hidden')){bootProgress!.value=percent;bootProgressLabel!.value=detail;bootProgress!.setAttribute('aria-valuetext',detail);bootStatus!.textContent='各方將領正集結兵力，先行部隊即將出發。'}artStatus.textContent=stage==='menu'?'各方將領正依序入列…':'先鋒隊伍正趕赴戰場，馬上就緒。'}
  },20_000,6,requestPriority)
  if(slowLoadTimer)window.clearInterval(slowLoadTimer)
  const stageFailures=results.filter(result=>!result.loaded).map(result=>result.url)
  failedArtUrls=[...new Set([...stageFailures,...lazyArtFailures])]
  if(stageFailures.length){
    failedArtStage=stage
    if(stage!=='deferred'&&stage!=='background')artLoaded=false
    if(stage==='deferred'||stage==='background'){
      console.warn('Optional battlefield artwork will retry in the background',stageFailures)
      artRetryButton.hidden=true;artLoading.classList.remove('art-background-error','art-priority-loading');artLoading.classList.add('hidden')
      if(stage==='background')scheduleBackgroundArtRetry()
      return false
    }
    artProgress.value=99;artProgressLabel.value=`集結受阻（${stageFailures.length}／${urls.length} 張失敗）`;artProgress.setAttribute('aria-valuetext',artProgressLabel.value)
    artStatus.textContent=`${stage==='priority'?'先鋒部隊':stage==='menu'?'指揮所':'戰場'}集結受阻：${urls.length} 張圖片有 ${stageFailures.length} 張載入失敗。${navigator.onLine===false?'目前似乎離線，請連上網路後按「重新集結」。':'請確認連線後按「重新集結」再試一次。'}`
    if(stage==='menu'||stage==='priority'){bootProgressLabel!.value=`${progressTitle}受阻（${stageFailures.length}／${urls.length} 張失敗）`;bootProgress!.setAttribute('aria-valuetext',bootProgressLabel!.value);bootStatus!.textContent=artStatus.textContent;bootRetryButton!.hidden=false;bootRetryButton!.title=`重新嘗試載入失敗的 ${stageFailures.length} 張圖片`;bootRetryButton!.setAttribute('aria-label',bootRetryButton!.title)}
    console.warn('Battlefield artwork failed to load',failedArtUrls)
    artRetryButton.textContent='重新集結';artRetryButton.title=`重新嘗試載入失敗的 ${stageFailures.length} 張圖片`;artRetryButton.setAttribute('aria-label',artRetryButton.title);artRetryButton.hidden=false
    artLoading.classList.remove('hidden')
    artLoading.classList.remove('art-priority-loading')
    return false
  }
  if(stage==='battlefield')artLoaded=true
  if(stage==='menu'||stage==='priority')bootRetryButton!.hidden=true
  if(lazyArtFailures.size){
    failedArtStage='lazy';artRetryButton.hidden=true;artLoading.classList.remove('art-background-error','art-priority-loading');artLoading.classList.add('hidden');scheduleBackgroundArtRetry()
  }else if(stage!=='deferred'){if(stage!=='background'){artProgress.value=100;artProgressLabel.value=stage==='menu'?`將領已入列（共 ${urls.length} 張）`:`先鋒已集結（共 ${urls.length} 張）`;artProgress.setAttribute('aria-valuetext',artProgressLabel.value)}artLoading.classList.remove('art-priority-loading','art-background-error');artLoading.classList.add('hidden')}
  return true
}
async function prepareGameArt(retry=false){
  artLoaded=false
  const openingFactions=[...new Set<Faction>([chosen,'jianguo'])]
  // Let the menu become usable as soon as its own images decode. Battlefield
  // requests start only after that, then continue loading behind the menu.
  // Install shared-image decode handlers before the opening image list starts
  // requests. Do not start those battlefield requests yet: menu art is the
  // only visible surface during this phase and should not compete with them.
  renderer.loadArt(retry,false,false)
  const heroImage=document.querySelector<HTMLImageElement>('#intro .intro-art img')
  const heroUrl=heroImage?.currentSrc||heroImage?.src
  const menuUrls=[factionPortraitSheet,...(heroUrl?[heroUrl]:[])]
  const menuImages=new Map<string,HTMLImageElement>()
  if(heroImage&&heroUrl)menuImages.set(heroUrl,heroImage)
  const portraitImages=Array.from(options.querySelectorAll<HTMLImageElement>('.portrait-sheet'))
  const portraitImage=portraitImages[0]
  if(retry)for(const image of portraitImages)if(image.complete&&image.naturalWidth===0){image.removeAttribute('src');image.src=factionPortraitSheet}
  if(portraitImage)menuImages.set(factionPortraitSheet,portraitImage)
  const openingFactionUrls=[...new Set(openingFactions.map(faction=>IMMEDIATE_FACTION_UNIT_ART_URLS[faction]?.[0]).filter((url):url is string=>Boolean(url)))]
  if(!await loadGameArt(menuUrls,'menu',menuImages))return false
  if(portraitImages.some(image=>!image.complete||image.naturalWidth===0)){
    artLoading.classList.remove('hidden')
    failedArtStage='menu';failedArtUrls=[factionPortraitSheet];const brokenPortraits=portraitImages.filter(image=>!image.complete||image.naturalWidth===0).length;artProgressLabel.value=`將領入列受阻（${brokenPortraits}／${portraitImages.length} 張未抵達）`;artProgress.setAttribute('aria-valuetext',artProgressLabel.value);artStatus.textContent=`部分勢力將領尚未抵達（${brokenPortraits}／${portraitImages.length} 張將領圖未載入）。${navigator.onLine===false?'目前似乎離線，請連上網路後按「重新集結」。':'請確認連線後按「重新集結」再試一次。'}`;artRetryButton.textContent='重新集結';artRetryButton.title='重新嘗試載入將領圖';artRetryButton.setAttribute('aria-label',artRetryButton.title);artRetryButton.hidden=false;bootProgressLabel!.value=artProgressLabel.value;bootProgress!.setAttribute('aria-valuetext',bootProgressLabel!.value);bootStatus!.textContent=artStatus.textContent;bootRetryButton!.hidden=false;bootRetryButton!.title='重新嘗試載入將領圖';bootRetryButton!.setAttribute('aria-label',bootRetryButton!.title);return false
  }
  // The menu is now fully drawable. Start only this match's first-frame art;
  // later eras, factions, and decorations remain in the background batches.
  const battlefieldImages=renderer.prepareOpeningFactionArtImages(openingFactions)
  artLoading.dataset.menuReady='true'
  if(bootLoading&&!bootLoading.hasAttribute('hidden')){bootProgress!.value=100;bootProgressLabel!.value='指揮所已整備；部隊正在集結。';bootLoading.setAttribute('hidden','')}
  if(!lazyArtFailures.size){artLoading.classList.remove('art-priority-loading','art-background-error');artLoading.classList.add('hidden')}
  const coreImages=renderer.prepareOpeningCoreArtImages()
  // Gate only on art that appears in the opening frame. Naval and air sheets
  // are requested as soon as the match starts, then promoted if first used
  // while still downloading; they must not delay an infantry-only opening.
  const firstFrameImages=new Map<string,HTMLImageElement>([
    ...battlefieldImages,
    ...coreImages,
  ])
  const openingArtLoad=loadGameArt([...firstFrameImages.keys()],'priority',firstFrameImages,{start:0,end:100})
  artPreload=openingArtLoad
  // 背景分批載入只在戰局開始後排程，按本局參戰勢力、目前時代與
  // 核能規則補齊。核能圖集延至新能源時代才低優先載入，避免首頁
  // 和早期陸戰下載尚未會用到的後期素材。
  // 全部走 'background' 載入階段，畫面不顯示背景載入進度。
  pendingBackgroundArtStart=(factions=[chosen],nuclearEnabled=nuclearEraEnabled,retry=false)=>{
    if(backgroundArtInFlight){pendingBackgroundArtRequest={factions:[...factions],nuclearEnabled};return}
    backgroundArtInFlight=true
    void (async()=>{
      try{
        const batches=backgroundBatches(nuclearEnabled)
        if(batches.includes('sea-air')&&!await ensureEarlySeaAirArtLoaded(retry))return
        if(batches.includes('units')){
          const missing=missingBackgroundFactions([...backgroundUnitArtFactions],dedupeMatchFactions(factions))
          if(missing.length){
            const backgroundUnitImages=renderer.prepareBackgroundUnitArtImages(missing)
            if(!await loadGameArt([...backgroundUnitImages.keys()],'background',backgroundUnitImages,{start:0,end:25}))return
            for(const faction of missing)backgroundUnitArtFactions.add(faction)
          }
        }
        const nuclearNeeded=nuclearEnabled&&Boolean(game?.era.some(era=>era>=3))
        const afterNuclear=nuclearNeeded?55:25
        if(batches.includes('nuclear')&&nuclearNeeded&&!backgroundNuclearArtStarted){
          if(!await ensureNuclearArtLoaded(retry,{start:25,end:afterNuclear},'low'))return
          backgroundNuclearArtStarted=true
        }
        if(batches.includes('world')&&!backgroundWorldArtStarted){
          // Only warm the eras represented in this match's current checkpoint.
          // Future era art remains lazy and is requested when the renderer first
          // draws a building from that era. There are no map-specific image files;
          // terrain and landscape atlases are shared by the procedural maps.
          const matchEras=game?[...new Set(game.era)]:[]
          const backgroundWorldImages=renderer.prepareBackgroundWorldArtImages(matchEras)
          if(!await loadGameArt([...new Set([...CORE_GAME_ART_URLS,...backgroundWorldImages.keys()])],'background',backgroundWorldImages,{start:afterNuclear,end:100}))return
          backgroundWorldArtStarted=true
        }
        backgroundArtRetryCount=0
      }finally{
        backgroundArtInFlight=false
        const queued=pendingBackgroundArtRequest
        pendingBackgroundArtRequest=null
        if(queued)pendingBackgroundArtStart?.(queued.factions,queued.nuclearEnabled)
      }
    })()
  }
  void openingArtLoad.then(ready=>{
    if(!ready)return
    for(const url of openingFactionUrls)loadedImmediateFactionArtUrls.add(url)
    artLoaded=true
    artProgress.value=100;artProgressLabel.value='先鋒已集結'
    if(!lazyArtFailures.size)artLoading.classList.add('hidden')
    // Sea/air art stays deferred until beginMatch starts the background
    // batches. The menu and a land-only first frame do not need those sheets.
    // 此處只代表首戰需要的勢力與建築圖已就緒；海空圖由開戰後的
    // background batch 載入，避免玩家停留首頁時先下載未用素材。
  })
  renderer.loadDeferredArt(retry,false)
  return true
}
function ensureEarlySeaAirArtLoaded(retry=false){
  if(earlySeaAirArtLoad&&!retry)return earlySeaAirArtLoad
  const images=renderer.prepareEarlyBackgroundUnitArtImages('low')
  const pending=loadGameArt([...images.keys()],'background',images,{start:0,end:100},'low').then(ready=>{
    if(!ready&&earlySeaAirArtLoad===pending)earlySeaAirArtLoad=null
    return ready
  })
  earlySeaAirArtLoad=pending
  return pending
}
async function waitForOpeningArt(){
  while(!artLoaded){
    const pending=artPreload,ready=await pending
    if(!ready)return false
    if(artLoaded)return true
    if(artPreload===pending)return false
  }
  return true
}
async function ensureNuclearArtLoaded(retry=false,progressRange?:{start:number;end:number},priority:'high'|'low'='high'){
  if(!nuclearEraEnabled)return true
  if(nuclearArtPreload&&!retry)return nuclearArtPreload
  const pending=loadGameArt(NUCLEAR_GAME_ART_URLS,'background',renderer.prepareNuclearArtImages(priority),progressRange,priority).then(ready=>{
    if(ready)renderer.prepareGiantMechArtForRendering()
    else nuclearArtPreload=null
    return ready
  })
  nuclearArtPreload=pending
  return pending
}
async function ensureImmediateFactionArt(factions:readonly Faction[],includeAntiAir=false){
  const urls=[...new Set(factions.flatMap(faction=>includeAntiAir?IMMEDIATE_FACTION_UNIT_ART_URLS[faction]??[]:IMMEDIATE_FACTION_UNIT_ART_URLS[faction]?.[0]?[IMMEDIATE_FACTION_UNIT_ART_URLS[faction][0]]:[]))]
  for(;;){
    const missing=urls.filter(url=>!loadedImmediateFactionArtUrls.has(url))
    if(!missing.length)return true
    if(immediateFactionArtLoad){const ready=await immediateFactionArtLoad;if(!ready)return false;continue}
    immediateFactionArtLoad=(async()=>{
      const images=renderer.prepareOpeningArtImages(factions,includeAntiAir)
      if(!await loadGameArt(missing,'priority',images))return false
      return true
    })()
    const ready=await immediateFactionArtLoad
    if(ready)for(const url of missing)loadedImmediateFactionArtUrls.add(url)
    immediateFactionArtLoad=null
    if(!ready)return false
  }
}
artRetryButton.addEventListener('click',()=>{if(failedArtUrls.length&&failedArtStage==='background'){artRetryButton.hidden=true;pendingBackgroundArtStart?.(game?.factions??[chosen],nuclearEraEnabled,true);return}if(failedArtUrls.length&&failedArtStage==='lazy'){artRetryButton.hidden=true;renderer.retryRequestedArt(nuclearEraEnabled);return}if(failedArtUrls.length&&failedArtStage==='deferred'){artRetryButton.hidden=true;renderer.retryRequestedArt(nuclearEraEnabled);if(nuclearEraEnabled)void ensureNuclearArtLoaded(true);return}if(failedArtUrls.length){artRetryButton.hidden=true;bootRetryButton!.hidden=true;bootLoading?.removeAttribute('hidden');void prepareGameArt(true).then(ready=>{if(ready){if(pendingStart){const pending=pendingStart;void receiveStartCheckpoint(pending.checkpoint,pending.message,pending.gateId,pending.roundId)}resumePendingArtGatedMatch()}})}})
bootRetryButton?.addEventListener('click',()=>artRetryButton.click())
const audio=new GameAudio()
let audioUnlockPromise:Promise<void>|null=null
function unlockAudio(){if(!audioUnlockPromise)audioUnlockPromise=audio.unlock().then(()=>{const button=document.getElementById('sound');button?.setAttribute('data-audio-ready','true');syncAudioSettingsUi();audio.commandFeedback('rally');syncAudioSettingsUi();document.removeEventListener('pointerdown',unlockAudioFromGesture,true);document.removeEventListener('keydown',unlockAudioFromGesture,true)}).catch(error=>{audioUnlockPromise=null;document.getElementById('sound')?.setAttribute('data-audio-ready','false');throw error});return audioUnlockPromise}
function unlockAudioFromGesture(event:Event){if(event.target instanceof Element&&event.target.closest('.audio-settings'))return;void unlockAudio().catch(error=>console.warn('Audio could not unlock after a user gesture',error))}
document.addEventListener('pointerdown',unlockAudioFromGesture,true)
document.addEventListener('keydown',unlockAudioFromGesture,true)
function feedbackAtDestination(x:number,y:number,mode:string){const markerMode=mode==='attack-move'||mode==='nuclear-strike'?'attack-move':mode==='patrol'?'patrol':mode==='rally'?'rally':'move';renderer.commandMarker(x,y,markerMode);audio.commandFeedback(markerMode)}
function movementFeedbackForSelected(unitIds?:readonly number[]){if(!game)return;const selectedIds=unitIds?new Set(unitIds):game.selected,movingUnits=game.units.filter(unit=>selectedIds.has(unit.id)&&unit.team===playerTeam&&unit.hp>0),hasAir=movingUnits.some(unit=>UNIT[unit.type].domain==='air'),hasSea=movingUnits.some(unit=>UNIT[unit.type].domain==='sea'),hasVehicle=movingUnits.some(unit=>unit.type==='cannon'||unit.type==='aa-vehicle'||unit.type==='giant-mech');if(hasAir)audio.movementFeedback('air');else if(hasSea)audio.movementFeedback('sea');else if(hasVehicle)audio.movementFeedback('vehicle')}
function updateMovementEngineAudio(){
  const domains=new Set<'vehicle'|'sea'|'air'>()
  if(game&&!paused&&!battleHolding&&game.winner===null&&!game.draw){
    const {left,top,right,bottom}=renderer.worldViewportBounds(150)
    for(const unit of game.units){
      if(unit.hp<=0||unit.embarkedOn!==null||unit.buildingId!==undefined||unit.x<left||unit.x>right||unit.y<top||unit.y>bottom||!game.isAlly(playerTeam,unit.team)&&!game.isVisible(playerTeam,unit)||!unit.target||Math.hypot(unit.target.x-unit.x,unit.target.y-unit.y)<36)continue
      const domain=UNIT[unit.type].domain
      if(domain==='air')domains.add('air')
      else if(domain==='sea')domains.add('sea')
      else if(unit.type==='cannon'||unit.type==='aa-vehicle'||unit.type==='giant-mech')domains.add('vehicle')
    }
  }
  audio.setMovingEngineDomains(domains)
}
setInterval(updateMovementEngineAudio,180)
let game:RTSGame|null=null
if(import.meta.env.DEV)(window as Window&{__gameDebug?:{tick:()=>number|null;roundId:()=>number;aiDifficulty:()=>AIDifficulty|null;aiTeams:()=>Team[];screenPointFor:(type:BuildingType,team:Team)=>Point|null;screenResourcePointFor:(type:Resource)=>Point|null;selectedWorkers:()=>Array<{id:number;harvestId:number|null}>;centerOn:(type:BuildingType,team:Team)=>boolean}}).__gameDebug={tick:()=>game?.tick??null,roundId:()=>roundId,aiDifficulty:()=>game?.aiDifficulty??null,aiTeams:()=>game?game.playerNames.map((_,team)=>team as Team).filter(team=>game!.isAiTeam(team)):[],screenPointFor:(type,team)=>{const building=game?.buildings.find(value=>value.type===type&&value.team===team);return building?{x:(building.x-renderer.camera.x)*renderer.camera.zoom,y:(building.y-renderer.camera.y)*renderer.camera.zoom}:null},screenResourcePointFor:type=>{const worker=game?.units.find(value=>value.type==='worker'&&value.team===playerTeam),nodes=game?.nodes.filter(value=>value.type===type&&value.amount>0).sort((a,b)=>Math.hypot(a.x-(worker?.x??0),a.y-(worker?.y??0))-Math.hypot(b.x-(worker?.x??0),b.y-(worker?.y??0)))??[],node=nodes.find(value=>{const x=(value.x-renderer.camera.x)*renderer.camera.zoom,y=(value.y-renderer.camera.y)*renderer.camera.zoom;return x>=20&&x<=renderer.width-220&&y>=20&&y<=renderer.height-190});return node?{x:(node.x-renderer.camera.x)*renderer.camera.zoom,y:(node.y-renderer.camera.y)*renderer.camera.zoom}:null},selectedWorkers:()=>game?.units.filter(unit=>unit.type==='worker'&&game!.selected.has(unit.id)).map(unit=>({id:unit.id,harvestId:unit.harvestId}))??[],centerOn:(type,team)=>{const building=game?.buildings.find(value=>value.type===type&&value.team===team);if(!building)return false;renderer.center(building.x,building.y);return true}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.screenPointForAvailableWorker=(team:number)=>{const unit=game?.units.find(value=>value.type==='worker'&&value.team===team&&value.hp>0&&value.buildingId===undefined&&value.embarkedOn===null&&value.shelteredIn===undefined);return unit?{x:(unit.x-renderer.camera.x)*renderer.camera.zoom,y:(unit.y-renderer.camera.y)*renderer.camera.zoom}:null};debug.prepareShelterUiScenario=(team:number)=>{if(!game||!Number.isInteger(team)||team<0||team>=game.factions.length)return false;const hq=game.buildings.find(value=>value.type==='hq'&&value.team===team);if(!hq)return false;game.era[team]=Math.max(game.era[team],1);game.buildings.push({...hq,id:99999,type:'shelter',x:hq.x+280,y:hq.y,progress:1,hp:720,maxHp:720,queue:[]});return true};debug.prepareSeaAirHeadingScenario=()=>{if(!game)return null;game.mapId='isles';game.era[1]=2;const debugGame=game as unknown as {spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState;command:(x:number,y:number,team:Team,ids:number[])=>boolean};const seaTypes:UnitType[]=['transport','gunboat','fastboat','warship','destroyer','armoredship'],airTypes:UnitType[]=['aircraft','interceptor','bomber'],units:Array<{team:Team;type:UnitType;id:number;x:number;y:number;goal:number}>=[];for(const [team,x,goal] of [[0,1320,1650]] as const){for(const [index,type] of seaTypes.entries()){const unit=debugGame.spawnUnit(team,type,x+index*45,980);units.push({team,type,id:unit.id,x:unit.x,y:unit.y,goal:goal+index*45})}for(const [index,type] of airTypes.entries()){const unit=debugGame.spawnUnit(team,type,x+500,980+index*60);units.push({team,type,id:unit.id,x:unit.x,y:unit.y,goal})}}const mech=debugGame.spawnUnit(0,'giant-mech',2380,1700);const b2=debugGame.spawnUnit(0,'b2',2320,1520);b2.nuclearBombLoaded=true;const commands=units.map(unit=>debugGame.command(unit.goal,unit.y,unit.team,[unit.id]));commands.push(debugGame.command(2700,1700,0,[mech.id]));renderer.center(1700,1000);return commands.every(Boolean)?{mech:mech.id,b2:b2.id,units:units.map(({team,type,id,x,y})=>({team,type,id,startX:x,startY:y}))}:null};debug.turnSeaAirScenario=(ids:number[])=>{if(!game)return false;const current=game as unknown as {units:UnitState[];command:(x:number,y:number,team:Team,ids:number[])=>boolean},units=current.units.filter(unit=>ids.includes(unit.id)&&unit.team===0&&(UNIT[unit.type].domain==='sea'||UNIT[unit.type].domain==='air'));return units.length===ids.length&&units.every(unit=>current.command(unit.x-250,500,unit.team,[unit.id]))};debug.screenPointForUnit=(type:UnitType,team:Team)=>{const unit=game?.units.find(value=>value.type===type&&value.team===team);return unit?{x:(unit.x-renderer.camera.x)*renderer.camera.zoom,y:(unit.y-renderer.camera.y)*renderer.camera.zoom}:null};debug.screenPointForBuilding=(type:BuildingType,team:Team)=>{const building=game?.buildings.find(value=>value.type===type&&value.team===team);return building?{x:(building.x-renderer.camera.x)*renderer.camera.zoom,y:(building.y-renderer.camera.y)*renderer.camera.zoom}:null};debug.visualUnitPose=(id:number)=>{const unit=game?.units.find(value=>value.id===id);if(!unit)return null;const visual=renderer as unknown as {unitPositions:Map<number,Point>;unitVisualHeading:Map<number,number>},position=visual.unitPositions.get(id)??unit;return{x:(position.x-renderer.camera.x)*renderer.camera.zoom,y:(position.y-renderer.camera.y)*renderer.camera.zoom,worldX:unit.x,worldY:unit.y,heading:visual.unitVisualHeading.get(id)??unit.heading??0,sampledAt:performance.now(),target:unit.target,targetId:unit.targetId}};debug.attackVisualUnit=(id:number)=>{const unit=game?.units.find(value=>value.id===id);if(!unit)return false;unit.attackTimer=UNIT['giant-mech'].cooldown;return true};debug.damageVisualUnit=(id:number)=>{const unit=game?.units.find(value=>value.id===id);if(!unit)return false;unit.hp=Math.max(1,unit.hp-10);return true};debug.releaseB2Visual=(id:number)=>{const unit=game?.units.find(value=>value.id===id&&value.type==='b2');if(!unit)return false;unit.nuclearBombLoaded=true;unit.nuclearCountdown=9.5;unit.nuclearAim={x:unit.x+300,y:unit.y};return true};debug.killVisualUnit=(id:number)=>{const unit=game?.units.find(value=>value.id===id);if(!unit)return false;unit.hp=0;return true};debug.triggerNuclearSyncScenario=()=>{if(!game)return false;const nuclearGame=game as unknown as {era:number[];spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState};nuclearGame.era[0]=4;const bomber=nuclearGame.spawnUnit(0,'b2',WORLD.width/2,WORLD.height/2);bomber.nuclearBombLoaded=true;bomber.nuclearCountdown=.05;bomber.nuclearAim={x:WORLD.width/2,y:WORLD.height/2};return true};debug.triggerNuclearPlantSyncScenario=()=>{if(!game)return false;const scenario=game as unknown as {spawnBuilding:(team:Team,type:'nuclear-plant',x:number,y:number,complete:boolean)=>{hp:number};damage:(target:{hp:number},amount:number,type:UnitType,team:Team)=>void},plant=scenario.spawnBuilding(0,'nuclear-plant',WORLD.width/2+600,WORLD.height/2,true);scenario.damage(plant,plant.hp+1,'cannon',1);return plant.hp<=0};debug.falloutZones=()=>structuredClone(game?.falloutZones??[]);debug.nuclearShockZones=()=>structuredClone(game?.nuclearShockZones??[]);debug.preparePlayerB2ControlScenario=()=>{if(!game||!started)return null;game.setAiTeams([]);const hq=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq'),spawn=game as unknown as {spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState};if(!hq)return null;const bomber=spawn.spawnUnit(playerTeam,'b2',hq.x+180,hq.y);bomber.nuclearBombLoaded=true;bomber.airParked=true;renderer.center(bomber.x,bomber.y);const screen=(x:number,y:number)=>({x:(x-renderer.camera.x)*renderer.camera.zoom,y:(y-renderer.camera.y)*renderer.camera.zoom});updateHud();const rawStrike=screen(bomber.x+720,bomber.y+180);return{unit:screen(bomber.x,bomber.y),flight:screen(bomber.x+260,bomber.y+40),armedFlight:screen(bomber.x+420,bomber.y+120),strike:{x:Math.max(40,Math.min(renderer.width-40,rawStrike.x)),y:Math.max(140,Math.min(renderer.height-360,rawStrike.y))}}};debug.playerB2ControlState=()=>{const bomber=game?.units.find(unit=>unit.team===playerTeam&&unit.type==='b2');return bomber?{airParked:bomber.airParked??false,target:bomber.target?{...bomber.target}:null,targetId:bomber.targetId,nuclearCountdown:bomber.nuclearCountdown,nuclearAim:bomber.nuclearAim?{...bomber.nuclearAim}:null,nuclearStrikeOrder:bomber.nuclearStrikeOrder??false}:null}}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.localPlayerTeam=()=>playerTeam;debug.prepareNetworkB2ControlScenario=(team:number)=>{if(!game||!started||!Number.isInteger(team)||team<0||team>=game.factions.length)return false;const hq=game.buildings.find(building=>building.type==='hq'&&building.team===team),scenario=game as unknown as {spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState};if(!hq)return false;const bomber=scenario.spawnUnit(team as Team,'b2',hq.x+180,hq.y);bomber.nuclearBombLoaded=true;bomber.airParked=true;return bomber.id};debug.screenPointForB2Control=(team:number,dx=0,dy=0)=>{const bomber=game?.units.find(unit=>unit.team===team&&unit.type==='b2');return bomber?{x:(Math.max(24,Math.min(WORLD.width-24,bomber.x+dx))-renderer.camera.x)*renderer.camera.zoom,y:(Math.max(24,Math.min(WORLD.height-24,bomber.y+dy))-renderer.camera.y)*renderer.camera.zoom}:null};debug.screenPointForB2StrikeTarget=(team:number)=>{const bomber=game?.units.find(unit=>unit.team===team&&unit.type==='b2');return bomber?{x:(WORLD.width/2-renderer.camera.x)*renderer.camera.zoom,y:(bomber.y-renderer.camera.y)*renderer.camera.zoom}:null};debug.networkB2ControlState=(team:number)=>{const bomber=game?.units.find(unit=>unit.team===team&&unit.type==='b2');return bomber?{airParked:bomber.airParked??false,target:bomber.target?{...bomber.target}:null,targetId:bomber.targetId,nuclearCountdown:bomber.nuclearCountdown,nuclearStrikeOrder:bomber.nuclearStrikeOrder??false,nuclearAim:bomber.nuclearAim?{...bomber.nuclearAim}:null}:null};debug.resetNetworkB2ControlScenario=(team:number)=>{const bomber=game?.units.find(unit=>unit.team===team&&unit.type==='b2');if(!bomber)return false;bomber.airParked=true;bomber.target=null;bomber.targetId=null;bomber.attackMove=false;delete bomber.nuclearStrikeOrder;delete bomber.nuclearCountdown;delete bomber.nuclearTargetTeam;delete bomber.nuclearAim;return true}}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.screenPointForBuildSite=(type:BuildingType,team:Team)=>{if(!game)return null;const hq=game.buildings.find(value=>value.type==='hq'&&value.team===team);if(!hq)return null;for(let radius=150;radius<=390;radius+=30)for(let index=0;index<32;index++){const angle=index*Math.PI/16,x=hq.x+Math.cos(angle)*radius,y=hq.y+Math.sin(angle)*radius,sx=(x-renderer.camera.x)*renderer.camera.zoom,sy=(y-renderer.camera.y)*renderer.camera.zoom;if(sx<25||sx>renderer.width-25||sy<25||sy>renderer.height-25||game.buildFailureReason(type,x,y,team))continue;return{x:sx,y:sy}}return null}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.prepareNuclearEraActionScenario=(team:number)=>{if(!game||!started||!game.nuclearEraEnabled||!Number.isInteger(team)||team<0||team>=game.factions.length)return false;const seat=team as Team,hq=game.buildings.find(building=>building.team===seat&&building.type==='hq');if(!hq)return false;game.era[seat]=3;game.eraQueue[seat]=null;game.wallets[seat]={food:10000,wood:10000,stone:10000,metal:10000,fuel:10000};if(!game.buildings.some(building=>building.team===seat&&building.type==='forge'&&building.hp>0))(game as unknown as {spawnBuilding:(team:Team,type:BuildingType,x:number,y:number,complete:boolean)=>unknown}).spawnBuilding(seat,'forge',hq.x+260,hq.y-180,true);game.researchQueue[seat]={tech:'renewables',remaining:3600,total:3600};updateHud();return true};debug.nuclearEraActionState=(team:number)=>game&&Number.isInteger(team)&&team>=0&&team<game.factions.length?{enabled:game.nuclearEraEnabled,era:game.era[team],eraTarget:game.eraQueue[team]?.target??null,research:game.researchQueue[team]?.tech??null}:null}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.injectCombatHit=()=>{if(!game)return false;const target=game.units.find(unit=>unit.team===playerTeam&&unit.type==='worker'&&unit.hp>0),attackerTeam=game.playerNames.map((_,team)=>team as Team).find(team=>game!.isAiTeam(team)&&!game!.isAlly(playerTeam,team));if(!target||attackerTeam===undefined)return false;(game as unknown as {damage:(target:UnitState,amount:number,type:UnitType,team:Team)=>void}).damage(target,1,'infantry',attackerTeam);return true};debug.injectNuclearAlert=()=>{if(!game)return false;game.events.push({type:'nuclear-global-alert',countdownSeconds:NUCLEAR_COUNTDOWN_SECONDS,message:'全圖核警報：B-2 核打擊倒數，落點情報未公開。'});return true}}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.injectCombatDestroy=()=>{if(!game)return false;const home=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq'),targetTeam=game.playerNames.map((_,team)=>team as Team).find(team=>game!.isAiTeam(team)&&!game!.isAlly(playerTeam,team));if(!home||targetTeam===undefined)return false;const internals=game as unknown as {spawnBuilding:(team:Team,type:BuildingType,x:number,y:number,complete:boolean)=>BuildingState;damage:(target:BuildingState,amount:number,type:UnitType,team:Team)=>void},target=internals.spawnBuilding(targetTeam,'house',home.x+260,home.y+150,true);internals.damage(target,target.hp+1,'infantry',playerTeam);return target.hp<=0}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.prepareNuclearFuelGatherScenario=()=>{if(!game||!started||!game.nuclearEraEnabled)return false;const home=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq'),region=home?landRegionAt(game.mapId,home.x,home.y):-1,node=game.nodes.find(candidate=>candidate.type==='fuel'&&landRegionAt(game!.mapId,candidate.x,candidate.y)===region);if(!node)return false;game?.setAiTeams([]);game.era[playerTeam]=3;game.eraQueue[playerTeam]=null;game.wallets[playerTeam]={food:10000,wood:10000,stone:10000,metal:10000,fuel:0};updateHud();return true};debug.prepareNuclearFuelTradeScenario=()=>{if(!game||!started||!game.nuclearEraEnabled)return false;game?.setAiTeams([]);game.era[playerTeam]=3;game.eraQueue[playerTeam]=null;game.researchQueue[playerTeam]=null;if(!game.technologies[playerTeam].includes('trade'))game.technologies[playerTeam].push('trade');game.wallets[playerTeam]={food:10000,wood:1800,stone:10000,metal:10000,fuel:0};updateHud();return true};debug.nuclearFuelTradeState=()=>game?{fuel:Math.floor(game.wallets[playerTeam].fuel),wood:Math.floor(game.wallets[playerTeam].wood)}:null;debug.nuclearFuelGatherState=()=>game?{era:game.era[playerTeam],fuel:Math.floor(game.wallets[playerTeam].fuel),assigned:game.units.filter(unit=>unit.team===playerTeam&&unit.type==='worker'&&unit.harvestId!==null&&game!.nodes.find(node=>node.id===unit.harvestId)?.type==='fuel').length}:null;debug.prepareNuclearEraUpgradeScenario=()=>{if(!game||!started||!game.nuclearEraEnabled)return false;game.era[playerTeam]=0;game.eraQueue[playerTeam]=null;game.researchQueue[playerTeam]=null;game.wallets[playerTeam]={food:10000,wood:10000,stone:10000,metal:10000,fuel:10000};game.setAiTeams([]);updateHud();return true};debug.completeNuclearEraUpgradeForTest=()=>{if(!game||!game.eraQueue[playerTeam])return false;for(let tick=0;game.eraQueue[playerTeam]&&tick<1000;tick++)game.update(.05);updateHud();return !game.eraQueue[playerTeam]};debug.nuclearEraProgressionState=()=>game?{enabled:game.nuclearEraEnabled,era:game.era[playerTeam],maxEra:game.maxEra,queuedTarget:game.eraQueue[playerTeam]?.target??null}:null}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.beginNuclearQuakeForTest=()=>{if(!game)return false;game.nuclearQuakePulses=[Math.max(0,game.time-.2)];return true};debug.setNuclearQuakeAgeForTest=(age:number)=>{if(!game||!Number.isFinite(age)||age<0||age>NUCLEAR_QUAKE_DURATION_SECONDS)return false;game.nuclearQuakePulses=[Math.max(0,game.time-age)];return true};debug.screenPointForBuilding=(type:BuildingType,team:Team)=>{const building=game?.buildings.find(value=>value.type===type&&value.team===team&&value.hp>0);return building?renderer.toScreen(building.x,building.y):null};debug.nuclearScreenCoordinateSample=()=>{if(!game)return null;const building=game.buildings.find(value=>value.type==='hq'&&value.team===playerTeam);if(!building)return null;const screen=renderer.toScreen(building.x,building.y),world=renderer.toWorld(screen.x,screen.y),unshaken={x:(building.x-renderer.camera.x)*renderer.camera.zoom,y:(building.y-renderer.camera.y)*renderer.camera.zoom};return{screen,world,map:{x:building.x,y:building.y},zoom:renderer.camera.zoom,offset:{x:screen.x-unshaken.x,y:screen.y-unshaken.y}}}}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.prepareNuclearEraCombatSelectionScenario=(team:number)=>{if(!game||!Number.isInteger(team)||team<0||team>=game.factions.length)return false;const hq=game.buildings.find(building=>building.type==='hq'&&building.team===team);if(!hq)return false;const debugGame=game as unknown as {spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState};debugGame.spawnUnit(team as Team,'infantry',hq.x+280,hq.y+40);updateHud();return true}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.prepareNuclearEraConstructionSelectionScenario=(team:number)=>{if(!game||!Number.isInteger(team)||team<0||team>=game.factions.length)return null;const hq=game.buildings.find(building=>building.type==='hq'&&building.team===team);if(!hq)return null;const building={...hq,id:99998,type:'house' as BuildingType,x:hq.x+360,y:hq.y+180,progress:.5,hp:BUILDING.house.hp*.5,maxHp:BUILDING.house.hp,queue:[]};game.buildings.push(building);updateHud();return{x:(building.x-renderer.camera.x)*renderer.camera.zoom,y:(building.y-renderer.camera.y)*renderer.camera.zoom}}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.prepareNuclearEraReloadSelectionScenario=(team:number)=>{if(!game||!Number.isInteger(team)||team<0||team>=game.factions.length)return false;const hq=game.buildings.find(building=>building.type==='hq'&&building.team===team);if(!hq)return false;const debugGame=game as unknown as {spawnUnit:(team:Team,type:UnitType,x:number,y:number)=>UnitState};const b2=debugGame.spawnUnit(team as Team,'b2',hq.x+350,hq.y-120);b2.nuclearReloadRemaining=3600;b2.nuclearReloadTotal=3600;updateHud();return true}}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug)debug.injectBuildingHit=()=>{if(!game)return false;const home=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq'),targetTeam=game.playerNames.map((_,team)=>team as Team).find(team=>game!.isAiTeam(team)&&!game!.isAlly(playerTeam,team));if(!home||targetTeam===undefined)return false;const internals=game as unknown as {spawnBuilding:(team:Team,type:BuildingType,x:number,y:number,complete:boolean)=>BuildingState;damage:(target:BuildingState,amount:number,type:UnitType,team:Team)=>void},target=internals.spawnBuilding(targetTeam,'house',home.x+260,home.y+150,true),renderState=renderer as unknown as {buildingHealth:Map<number,number>};renderState.buildingHealth.set(target.id,target.hp);internals.damage(target,1,'infantry',playerTeam);return target.hp<target.maxHp}}
let authorityCheckpoint:GameCheckpoint|null=null
const peerCheckpoints=new Map<string,GameCheckpoint>()
const peerProtocolVersions=new Map<string,number>()
const peerSnapshotCounts=new Map<string,number>()
const peerSnapshotHashHistory=new Map<string,Map<number,Set<string>>>()
const peerSnapshotHashReportAt=new Map<string,number>()
const peerResyncPending=new Set<string>()
const peerSnapshotSendFailureNoticeAt=new Map<string,number>()
const pendingPeerSnapshotSendFailures=new Map<string,string>()
let peerSnapshotFailureNoticeTimer:number|null=null
function queuePeerSnapshotSendFailureNotice(peerId:string,team:Team){
  const now=performance.now()
  if(now-(peerSnapshotSendFailureNoticeAt.get(peerId)??-Infinity)<=5000)return
  peerSnapshotSendFailureNoticeAt.set(peerId,now)
  pendingPeerSnapshotSendFailures.set(peerId,peerNicknames.get(peerId)??`玩家 ${team+1}`)
  if(peerSnapshotFailureNoticeTimer!==null)return
  peerSnapshotFailureNoticeTimer=window.setTimeout(()=>{
    peerSnapshotFailureNoticeTimer=null
    const names=[...pendingPeerSnapshotSendFailures.values()]
    pendingPeerSnapshotSendFailures.clear()
    if(names.length)toast(`與 ${names.join('、')} 的同步封包未送達，房間正在重試。`)
  },120)
}
function resolvePeerSnapshotSendFailureNotice(peerId:string){
  pendingPeerSnapshotSendFailures.delete(peerId)
  if(!pendingPeerSnapshotSendFailures.size&&peerSnapshotFailureNoticeTimer!==null){window.clearTimeout(peerSnapshotFailureNoticeTimer);peerSnapshotFailureNoticeTimer=null}
}
function resetPeerSnapshotSendFailureNotices(){
  if(peerSnapshotFailureNoticeTimer!==null)window.clearTimeout(peerSnapshotFailureNoticeTimer)
  peerSnapshotFailureNoticeTimer=null
  peerSnapshotSendFailureNoticeAt.clear()
  pendingPeerSnapshotSendFailures.clear()
}
let lastGuestSnapshotHashReportAt=-Infinity
let chosen:Faction='jianguo'
let matchSize=2
let aiDifficulty:'easy'|'standard'|'hard'='easy'
// 首頁核能規則勾選框是新局預設值的唯一來源，避免畫面勾選狀態與
// 模擬器規則上限分別維護後悄悄產生不一致。
let nuclearEraEnabled=(document.getElementById('nuclear-era-enabled') as HTMLInputElement).checked
let nuclearArtPreload:Promise<boolean>|null=null
let teamMode:'ffa'|'2v2'|'3v3'|'4v4'='ffa'
let roomCapacity:2|4|6|8=2
let chosenMap:MapId='strait'
const network=new V2Multiplayer()
if(import.meta.env.DEV)(window as Window&{__gameNetwork?:V2Multiplayer}).__gameNetwork=network
type HandoffDiagnostic={at:string;elapsedMs:number;stage:string;roundId?:number;tick?:number;leaderEpoch?:number;hash?:string;details?:Record<string,unknown>}
const handoffDebugEnabled=new URLSearchParams(location.search).get('handoff-debug')==='1'
const handoffDebugStartedAt=performance.now()
const handoffDiagnostics:HandoffDiagnostic[]=[]
if(handoffDebugEnabled){try{const saved=JSON.parse(sessionStorage.getItem('nanhai-handoff-diagnostics')??'[]');if(Array.isArray(saved))handoffDiagnostics.push(...saved.slice(-255))}catch{}}
function handoffTrace(stage:string,details:Omit<HandoffDiagnostic,'at'|'elapsedMs'|'stage'>={}){if(!handoffDebugEnabled)return;const entry:HandoffDiagnostic={at:new Date().toISOString(),elapsedMs:Math.round(performance.now()-handoffDebugStartedAt),stage,...details};handoffDiagnostics.push(entry);if(handoffDiagnostics.length>256)handoffDiagnostics.splice(0,handoffDiagnostics.length-256);const debugWindow=window as Window&{__handoffDiagnostics?:HandoffDiagnostic[]};debugWindow.__handoffDiagnostics=handoffDiagnostics;try{sessionStorage.setItem('nanhai-handoff-diagnostics',JSON.stringify(handoffDiagnostics))}catch{}console.info('[handoff-debug]',entry)}
if(handoffDebugEnabled){const debugWindow=window as Window&{__handoffDiagnostics?:HandoffDiagnostic[]};debugWindow.__handoffDiagnostics=handoffDiagnostics;handoffTrace('diagnostics-enabled',{details:{scope:'this browser tab; no room code, nickname, or seat token recorded'}})}
const authConfigured=Boolean(import.meta.env.VITE_AUTH_SERVER_URL)
const authorityTransport=import.meta.env.VITE_AUTH_TRANSPORT==='websocket'?'WSS':'WebRTC DataChannel'
const multiplayerHelp=document.querySelector('.network-panel small')
if(multiplayerHelp)multiplayerHelp.textContent=authConfigured?`目前使用 ${authorityTransport} 連接權威伺服器；伺服器負責模擬戰局，支援斷線重連與 AI 接手。`:'建立房間召集戰友，或輸入房間代碼加入戰局。玩家彼此連線作戰；房主離線時會由最近完成完整快照的玩家嘗試接手，若沒有合格快照則結束本局。'
let actionSequence=0
const pendingActionTimers=new Map<string,number>()
const pendingActionLabels=new Map<string,string>()
function clearPendingRoundActions(){for(const timer of pendingActionTimers.values())window.clearTimeout(timer);pendingActionTimers.clear();pendingActionLabels.clear()}
let online=false,started=false,roomReady=false,playerTeam:Team=0,hostHumans=new Map<string,Team>(),originalHumanSeats=new Set<Team>(),peerFactions=new Map<string,Faction>(),peerNicknames=new Map<string,string>(),peerReady=new Map<string,boolean>(),peerConversation=new Map<string,boolean>(),lobbyPlayers:V2LobbyPlayer[]=[],localReady=false,lastSync=0
let hostLeaderEpoch=0,handoffCandidatePeerId='',lastHandoffCheckpointAt=0,lastTransportResyncAt=0
let handoffCandidateStartedAt=0,handoffRefreshPending=false
let handoffOutstanding:{peerId:string;roundId:number;tick:number;leaderEpoch:number;hash:string;sentAt:number}|null=null
let pendingHandoff:{checkpoint:GameCheckpoint;roundId:number;leaderEpoch:number;roster:Array<{peerId:string;team:Team;faction:Faction;nickname:string}>;actionDedup:ReturnType<typeof guestActionDedup.snapshot>;matchRecordConsent:{hostTeam:Team;host:boolean;guests:Array<[Team,boolean]>}|null}|null=null
// 24 項：公開戰績的同意狀態。房主在邀請上架時同意公開；訪客只在加入當下
// 邀請已公開才算同意（加入後才公開不溯及既往），斷線重連不重設。
let hostPublicConsent=false
const peerPublicConsent=new Map<string,boolean>()
// 24 項：開戰時快照整場的同意狀態（以席位為鍵）；結算時依快照判斷，
// 不依當下人數（中途離線由 AI 接手的席位仍以開戰時的同意狀態為準）。
let matchRecordConsent:{hostTeam:Team;host:boolean;guests:Map<Team,boolean>}|null=null
const submittedPublicMatchRounds=new Set<number>()
function submitGuestPublicMatchAttestation(){if(!game||!started||network.authoritative||network.role!=='guest'||!network.publicMatch||(game.winner===null&&!game.draw)||submittedPublicMatchRounds.has(roundId))return;const players=game.playerNames.map((name,team)=>game!.isAiTeam(team as Team)?`AI（席位 ${team+1}）`:name);if(network.recordPublicMatch({map:game.mapId,players,winnerTeam:game.draw?null:game.winner,draw:game.draw,durationSeconds:game.time,alliances:game.alliances},roundId))submittedPublicMatchRounds.add(roundId)}
let checkpointImportToken=0,replaySeekToken=0
let matchmakingAiGame=false,pendingChallengePeer:string|null=null
type RematchProposal={id:string;votes:Set<number>;electorate:Map<string,Team>;timer:number}
let roundId=0,rematchProposal:RematchProposal|null=null,pendingRematchRequest:{id:string;peerId:string;team:Team}|null=null,pendingGuestRematchId=''
// 26 項「多人一致停戰」：與再戰提議同一模式（提議／投票／逾時 30 秒），但只在
// 戰局進行中可用。權威端是 P2P 房主或權威伺服器；客戶端只提議／投票，絕不自行啟動停戰。
// pendingGuestCeasefireId：'request:<id>' 已向房主／伺服器提議待開案；
// 'proposal:<id>' 收到他方提議待投票；'accepted:<id>' 已同意等待其他人。
let ceasefireProposal:CeasefireProposal|null=null,ceasefireProposalTimer=0
let pendingCeasefireRequest:{id:string;peerId:string;team:Team;durationSeconds:CeasefireDuration}|null=null
let pendingGuestCeasefireId='',ceasefireDurationSeconds:CeasefireDuration=60,ceasefireProgressMessage=''
// 23 項：斷線狀態機。connected 為正常；transient 為短暫中斷（60 秒內可重連）；
// timed-out 為重連逾時（空席已由 AI 接手）；room-ended 為房間已結束（不可重連）。
let connectionState:ReconnectState|'connected'='connected',disconnectStartedAt=0
const snapshotGuard=createSnapshotGuard()
const guestActionDedup=createActionDedup()
function clearConnectionState(){connectionState='connected';disconnectStartedAt=0}
function setConnectionState(state:ReconnectState,message?:string){const copy=message??RECONNECT_STATE_COPY[state];connectionState=state;if(state==='timed-out'||state==='room-ended'){clearPendingRoundActions();disconnectStartedAt=0}status(copy);toast(copy);if(state==='room-ended'){try{localStorage.removeItem(`nanhai-v2-seat-${network.code}`)}catch{}document.getElementById('reconnect')!.classList.add('hidden');document.getElementById('battle-reconnect')!.classList.add('hidden')}if(online&&started&&(network.role==='guest'||network.authoritative))showBattleGate(copy);const badge=document.getElementById('network-quality')!;if(online){badge.textContent=state==='room-ended'?'房間已結束':'連線中斷';badge.classList.remove('hidden','quality-good','quality-warn');badge.classList.add('quality-bad')}}
let battleHolding=false,battleGateId='',battleCountdown=0,lastHostSnapshot=0,battleRecovery=false,resumeRequested=false,hostSignalLost=false
let battleReadyPeers=new Set<string>()
const battleGate=document.createElement('div');battleGate.id='battle-gate';battleGate.className='overlay hidden';battleGate.setAttribute('role','dialog');battleGate.setAttribute('aria-modal','true');battleGate.innerHTML='<div class="result-card"><h2 id="battle-gate-title">各軍正在整備</h2><p id="battle-gate-copy" role="status"></p><p id="battle-gate-detail" role="status"></p><button id="battle-wait" class="gold-button">等待戰友歸隊</button><button id="battle-reconnect" class="gold-button secondary-button">重新連線</button><button id="battle-new-ai" class="gold-button secondary-button">結束本局，另開 AI 戰局</button><button id="battle-leave" class="gold-button secondary-button">結束本局，返回主畫面</button></div>';document.body.append(battleGate)
const rematchPrompt=document.createElement('div');rematchPrompt.id='rematch-prompt';rematchPrompt.className='overlay hidden';rematchPrompt.setAttribute('role','dialog');rematchPrompt.setAttribute('aria-modal','true');rematchPrompt.innerHTML='<div class="result-card"><h2>再戰提議</h2><p id="rematch-copy" role="status"></p><div class="result-actions"><button id="rematch-accept" class="gold-button">同意再戰</button><button id="rematch-decline" class="gold-button secondary-button">婉拒</button></div></div>';document.body.append(rematchPrompt)
// 26 項：停戰提議提示（與再戰提示同一樣式）與停戰進行中橫幅（與空襲橫幅同列）。
const ceasefirePrompt=document.createElement('div');ceasefirePrompt.id='ceasefire-prompt';ceasefirePrompt.className='overlay hidden';ceasefirePrompt.setAttribute('role','dialog');ceasefirePrompt.setAttribute('aria-modal','true');ceasefirePrompt.innerHTML='<div class="result-card"><h2>停戰提議</h2><p id="ceasefire-copy" role="status"></p><div class="result-actions"><button id="ceasefire-accept" class="gold-button">同意停戰</button><button id="ceasefire-decline" class="gold-button secondary-button">婉拒</button></div></div>';document.body.append(ceasefirePrompt)
// 第 74 輪：斷線等待與整備畫面資訊正確化（只改 main.ts，不新增按鈕）
// 原本等待畫面標題一律寫「各軍正在整備」，斷線、逾時、房間結束也照寫；
// 看不出已等多久、席位還保留多久，房主還差幾位戰友就緒也不寫；
// 「結束本局」兩顆按鈕按了就生效、沒有確認（戰場選單的結束卻有確認）。
// 以下依實際狀態同步標題、等待明細與按鈕說明，結束本局先確認。
let battleGateDetailTimer=0,battleGateShownAt=0
function battleGateTitle(copy:string){
  if(copy.startsWith('全軍就緒'))return'全軍就緒'
  if(connectionState==='room-ended'||copy.includes('房間已結束'))return'房間已結束'
  if(connectionState==='timed-out'||copy.includes('重連逾時'))return'重連逾時'
  if(hostSignalLost||copy.includes('訊號連線已中斷'))return'訊號連線中斷'
  if(copy.includes('驗證失敗')||copy.includes('將結束'))return'戰局無法繼續'
  if(battleRecovery||connectionState==='transient'||copy.includes('中斷')||copy.includes('暫停')||copy.includes('等待房主'))return'戰局已暫停'
  return'各軍正在整備'
}
function syncBattleGateInfo(){
  if(battleGate.classList.contains('hidden'))return
  const copy=document.getElementById('battle-gate-copy')!.textContent??''
  document.getElementById('battle-gate-title')!.textContent=battleGateTitle(copy)
  const detail=document.getElementById('battle-gate-detail')!
  if(copy.startsWith('全軍就緒'))detail.textContent=''
  else if(connectionState==='room-ended')detail.textContent='斷線等待資訊：本局無法重返，也不會把中斷算作你的戰敗；可另開 AI 戰局，或返回主畫面。'
  else if(connectionState==='timed-out')detail.textContent='斷線等待資訊：等待已超過 60 秒，空席已由 AI 接手；按「重新連線」可嘗試還原席位，或結束本局。'
  else if(disconnectStartedAt&&(connectionState==='transient'||battleRecovery)){
    const waited=Math.max(0,Math.floor((Date.now()-disconnectStartedAt)/1000))
    const remain=Math.max(0,Math.ceil((RECONNECT_TIMEOUT_MS-(Date.now()-disconnectStartedAt))/1000))
    detail.textContent=`斷線等待資訊：已等待約 ${waited} 秒，席位保留約剩 ${remain} 秒；逾時後空席由 AI 接手。等待期間請保持此頁開啟。`
  }
  else if(network.role==='host'&&battleGateId)detail.textContent=battleReadyPeers.size?`整備資訊：尚待 ${battleReadyPeers.size} 位戰友就緒，全員就緒後才會倒數開戰。`:'整備資訊：戰友已全員就緒，即將倒數開戰。'
  else if(battleGateShownAt)detail.textContent=`整備資訊：已等待約 ${Math.max(0,Math.floor((Date.now()-battleGateShownAt)/1000))} 秒；全員就緒後會倒數 3 秒開戰。`
  else detail.textContent=''
  const wait=document.getElementById('battle-wait') as HTMLButtonElement
  wait.title=hostSignalLost?'房主訊號連線已中斷，等待無法恢復本局；請另開 AI 戰局或返回主畫面':network.role==='host'?'重新傳送戰局給戰友並等待全員就緒；戰局保持暫停，不會結束本局':'保持戰局暫停並請房主恢復；不會結束本局，也可改按「重新連線」'
  wait.setAttribute('aria-label',wait.title)
  const reconnect=document.getElementById('battle-reconnect') as HTMLButtonElement
  reconnect.title=connectionState==='room-ended'?'房間已結束，無法重新連線':`用房間代碼 ${network.code||'（未知）'} 重新加入並嘗試還原席位 ${playerTeam+1}；成功後戰局會同步到最新狀態`
  reconnect.setAttribute('aria-label',reconnect.title)
  const newAi=document.getElementById('battle-new-ai') as HTMLButtonElement
  newAi.title='結束目前多人戰局，改開一局單人 AI 戰局；目前戰局無法復原，按下後會先確認'
  newAi.setAttribute('aria-label',newAi.title)
  const leave=document.getElementById('battle-leave') as HTMLButtonElement
  leave.title='結束目前多人戰局並返回主畫面；目前戰局無法復原，按下後會先確認'
  leave.setAttribute('aria-label',leave.title)
}
function showBattleGate(message:string){window.clearInterval(battleCountdown);battleCountdown=0;battleHolding=true;if(battleGate.classList.contains('hidden'))battleGateShownAt=Date.now();battleGate.classList.remove('hidden');document.getElementById('battle-reconnect')!.classList.toggle('hidden',network.role!=='guest'||connectionState==='room-ended');document.getElementById('battle-gate-copy')!.textContent=message;syncBattleGateInfo();if(!battleGateDetailTimer)battleGateDetailTimer=window.setInterval(syncBattleGateInfo,1000)}
function clearBattleGate(){battleRecovery=false;resumeRequested=false;hostSignalLost=false;document.getElementById('battle-wait')!.removeAttribute('disabled');window.clearInterval(battleCountdown);battleCountdown=0;window.clearInterval(battleGateDetailTimer);battleGateDetailTimer=0;battleGateShownAt=0;battleHolding=false;battleGateId='';battleReadyPeers.clear();battleGate.classList.add('hidden')}
function holdBattleStart(){
  window.clearInterval(battleCountdown);battleCountdown=0;battleHolding=true
  if(network.role==='host'){battleGateId=`${Date.now()}-${Math.random().toString(36).slice(2)}`;battleReadyPeers=new Set(hostHumans.keys())}
  showBattleGate(network.role==='host'?'等待所有戰友完成戰場整備；雙方就緒後才會倒數開戰。':'戰場已備妥，等待所有戰友就緒後一同開戰。')
}
function countDownBattle(id:string){
  if(id!==battleGateId)return
  battleRecovery=false;resumeRequested=false
  window.clearInterval(battleCountdown)
  const until=performance.now()+3000
  showBattleGate('全軍就緒，3 秒後開戰！')
  battleCountdown=window.setInterval(()=>{
    if(id!==battleGateId){window.clearInterval(battleCountdown);return}
    const remaining=Math.ceil((until-performance.now())/1000)
    if(remaining<=0){window.clearInterval(battleCountdown);battleCountdown=0;window.clearInterval(battleGateDetailTimer);battleGateDetailTimer=0;battleGateShownAt=0;battleHolding=false;battleGate.classList.add('hidden');lastTime=0;accumulator=0;lastHostSnapshot=performance.now();status(network.role==='host'?(game?.tick===0?'公平新戰局已開始，指揮官請下令！':'戰友已歸隊，戰局繼續。'):`多人戰局進行中 · 席位 ${playerTeam+1}`);toast('全軍出擊！')}
    else document.getElementById('battle-gate-copy')!.textContent=`全軍就緒，${remaining} 秒後開戰！`
  },100)
}
function releaseReadyBattle(){if(hostSignalLost||network.role!=='host'||!battleHolding||battleCountdown||battleReadyPeers.size||document.visibilityState==='hidden')return;network.send({type:'battle-go',gateId:battleGateId,roundId});countDownBattle(battleGateId)}
function hostUnavailable(message:string){battleRecovery=true;resumeRequested=false;if(connectionState==='connected'){connectionState='transient';disconnectStartedAt=Date.now()}showBattleGate(message)}
function noteHostSnapshot(){lastHostSnapshot=performance.now();clearConnectionState();if(battleRecovery&&!resumeRequested&&network.role==='guest'){resumeRequested=true;network.send({type:'request-resume',roundId})}}
function requestCheckpointResync(reason:string,tick:number,hash:string){const report={type:'resync',roundId,reason,tick:Number.isInteger(tick)&&tick>=0?tick:null,hash:/^[a-f0-9]{8,128}$/i.test(hash)?hash.slice(0,16):null,source:network.authoritative?`authority-${network.role??'unknown'}`:network.role??'unknown'};console.warn('[snapshot-integrity]',JSON.stringify(report));network.send(report)}
function reportGuestSnapshotHash(force=false){if(!started||!game||network.role!=='guest')return;const now=performance.now();if(!force&&now-lastGuestSnapshotHashReportAt<5000)return;const tick=game.tick,hash=game.stateHash();if(network.send({type:'snapshot-hash',roundId,tick,hash}))lastGuestSnapshotHashReportAt=now}
function rememberPeerSnapshotHash(peerId:string,checkpoint:GameCheckpoint){let history=peerSnapshotHashHistory.get(peerId);if(!history){history=new Map();peerSnapshotHashHistory.set(peerId,history)}let hashes=history.get(checkpoint.state.tick);if(!hashes){hashes=new Set();history.set(checkpoint.state.tick,hashes)}hashes.add(checkpoint.hash);while(hashes.size>4)hashes.delete(hashes.values().next().value!);while(history.size>256){const oldest=history.keys().next().value;if(oldest===undefined)break;history.delete(oldest)}}
function notifyHostPause(){if(!online||network.authoritative||network.role!=='host'||!started||matchmakingAiGame)return;holdBattleStart();showBattleGate('指揮官暫離，戰局已暫停；回到戰場後等待各軍就緒。');network.send({type:'host-paused',gateId:battleGateId,roundId})}
function requestBattleResume(){
  if(hostSignalLost||!online||network.authoritative||network.role!=='host'||!started||matchmakingAiGame)return
  holdBattleStart();for(const [peerId] of hostHumans)sendPeerCheckpoint(peerId,'start',true);releaseReadyBattle()
}
network.onSignalingDisconnect=()=>{if(!online||network.authoritative||network.role!=='host'||!started||!game||game.winner!==null||game.draw)return;hostSignalLost=true;showBattleGate('房主訊號連線已中斷；本機模擬已暫停，避免與接手玩家分歧。若接手未完成，請另開 AI 戰局或返回主畫面。');document.getElementById('battle-wait')!.setAttribute('disabled','');status('訊號服務中斷；本機模擬已安全暫停。')}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')notifyHostPause();else if(network.role==='guest'&&online&&battleHolding&&battleGateId)network.send({type:'battle-ready',gateId:battleGateId,roundId});else requestBattleResume()})
document.getElementById('battle-wait')!.addEventListener('click',()=>{if(network.role==='host')requestBattleResume();else{document.getElementById('battle-gate-copy')!.textContent='戰局保持暫停，正在等待房主歸隊；也可重新連線或結束本局。';syncBattleGateInfo();if(network.connectedCount)network.send({type:'request-resume',roundId})}})
document.getElementById('battle-reconnect')!.addEventListener('click',()=>{document.getElementById('battle-gate-copy')!.textContent='正在重新聯繫房主，請稍候…';syncBattleGateInfo();document.getElementById('reconnect')!.click()})
function confirmEndBattleFromGate(next:string){if(!started||!game||game.winner!==null||game.draw)return true;return window.confirm(`確定要結束目前多人戰局，${next}嗎？目前戰局無法復原，未儲存的進度會遺失；想繼續等戰友歸隊請按「取消」。`)}
document.getElementById('battle-new-ai')!.addEventListener('click',()=>{if(!confirmEndBattleFromGate('另開 AI 戰局'))return;returnToMainMenu();start()})
document.getElementById('battle-leave')!.addEventListener('click',()=>{if(confirmEndBattleFromGate('返回主畫面'))returnToMainMenu()})
setInterval(()=>{if(online&&!network.authoritative&&network.role==='guest'&&started&&game?.winner===null&&!game?.draw&&performance.now()-lastHostSnapshot>5000)hostUnavailable('戰局已暫停，正在等待房主恢復或已同步玩家接手。');if(connectionState==='transient'&&disconnectStartedAt&&reconnectTimedOut(disconnectStartedAt))setConnectionState('timed-out')},1000)
let joinAttemptPending=false,joinSequence=0,publicInviteConversationPending=false,publicInviteConversationActive=false
// v1.813（A-22）：加入前洽談的本機狀態。訪客／房主各一份，逾時由雙方各自計時。
let preJoinState:PreJoinChatState=createPreJoinChatState()
let preJoinMuted=false,preJoinReportSent=false
let preJoinTimeout=0
let preJoinInviteCode=''
let preJoinInviteNickname=''
const joinRequestStatus=document.createElement('div');joinRequestStatus.id='join-request-status';joinRequestStatus.className='join-request-status hidden';joinRequestStatus.setAttribute('role','status')
const joinRequestCopy=document.createElement('strong');const cancelJoin=document.createElement('button');cancelJoin.type='button';cancelJoin.textContent='取消應戰';cancelJoin.className='gold-button secondary-button';joinRequestStatus.append(joinRequestCopy,cancelJoin)
document.getElementById('network-status')!.before(joinRequestStatus)
function updateJoinRequest(message:string,pending=true){
  joinAttemptPending=pending
  joinRequestCopy.textContent=message
  joinRequestStatus.classList.toggle('hidden',!message)
  cancelJoin.hidden=!pending
  cancelJoin.textContent=publicInviteConversationActive?'婉拒邀請並離開':'取消應戰'
  const join=document.getElementById('join-room') as HTMLButtonElement
  ;(document.getElementById('create-room') as HTMLButtonElement).disabled=pending
  join.disabled=pending;join.textContent=pending?'挑戰已送出，等待回應':'加入房間'
  join.setAttribute('aria-busy',String(pending))
  ;(document.getElementById('room-code') as HTMLInputElement).disabled=pending
  document.querySelectorAll<HTMLButtonElement>('[data-public-join]').forEach(button=>{button.disabled=pending;button.textContent=pending?'已有挑戰等待回應':'加入應戰'})
}
cancelJoin.addEventListener('click',()=>{const declining=publicInviteConversationActive||publicInviteConversationPending;pendingStart=null;joinSequence++;publicInviteConversationPending=false;publicInviteConversationActive=false;network.close();online=false;roomReady=false;localReady=false;readyButton.classList.add('hidden');roomRoster.classList.add('hidden');chatDock.classList.add('hidden');chatDock.classList.remove('open');document.getElementById('chat-panel')!.classList.add('hidden');(document.getElementById('chat-toggle') as HTMLButtonElement).setAttribute('aria-expanded','false');updateJoinRequest(declining?'已婉拒公開邀請，可重新選擇對手。':'已取消應戰，可重新選擇對手。',false);status(declining?'已婉拒公開邀請。':'已取消應戰。');updateLobbyStage()})
const lobbyLatencies=new Map<number,number>()
let lastLobbyLatencyBroadcast=0
const roomRoster=document.getElementById('room-roster')!
let buildMode:BuildingType|null=null
let wallLineStart:Point|null=null
let tab:'build'|'train'|'era'|'research'|'market'='build'
let commandContextKey=''
let commandGridDeferred=false
let commandGridPointerReleased=false
let commandGridPointerInside=false
let commandGridPointerDown=false
const commandGrid=document.getElementById('command-grid')!
commandGrid.addEventListener('pointerenter',()=>{commandGridPointerInside=true;commandGridDeferred=true})
commandGrid.addEventListener('pointerleave',()=>{commandGridPointerInside=false;if(commandGridDeferred&&!commandGridPointerDown&&!commandGridPointerReleased){commandGridDeferred=false;updateHud()}})
commandGrid.addEventListener('focusout',event=>{if(!commandGrid.contains(event.relatedTarget as Node|null)&&commandGridDeferred){commandGridDeferred=false;updateHud()}})
commandGrid.addEventListener('pointerdown',()=>{commandGridPointerDown=true})
function finishCommandGridPointer(event:PointerEvent){
  if(!commandGridPointerDown)return
  commandGridPointerDown=false
  // Keep the pressed card alive until its click runs. Pointerup and click can
  // arrive in separate tasks on slower browsers; a timer here removed the card.
  if(event.target instanceof Node&&commandGrid.contains(event.target))return
  commandGridPointerReleased=true
  setTimeout(()=>{
    if(event.pointerType==='touch')commandGridPointerInside=false
    if(commandGrid.contains(document.activeElement))(document.activeElement as HTMLElement).blur()
    if(commandGridDeferred){commandGridDeferred=false;updateHud()}
  },0)
}
window.addEventListener('pointerup',finishCommandGridPointer)
window.addEventListener('pointercancel',finishCommandGridPointer)
let dragging:Point|null=null
// 第 21 輪：框選與選取操作。框選門檻改用螢幕像素（原本世界單位 15：
// 縮到最遠時手抖幾像素就變框選清掉選取，拉近時小框又被當點選）；
// Shift+點已選單位改為取消選取該單位；Esc／右鍵／視窗失焦取消框選，
// 不再在暫停選單背後或回到視窗後默默改掉選取。
let dragScreenStart:Point|null=null
function cancelDragSelection(){dragging=null;dragScreenStart=null;renderer.drag=null}
let edgePointer:Point={x:-100,y:-100}
let pointerOnWorld=false
let panLast:Point|null=null
let panOrigin:Point|null=null
let panMoved=false
let panButton:1|2|null=null
let minimapPanning=false
let cameraMoveSpeed=590
let hudScale=100
let cameraKeyPreset:'qwsd'|'ijkl'='qwsd'
let panResetTimer=0
let lastTime=0,accumulator=0,lastHud=0
let paused=false
let frameRecoveryPaused=false,consecutiveFrameFailures=0
let nuclearResultReadyAt=0,nuclearFinaleFocused=false
let replayMode=false,replayFinishNotified=false,replayPlaying=true,replaySpeed=1
let tutorialActive=false,tutorialIndex=0,tutorialStepDone=false,tutorialInitialInfantry=0,tutorialAttackMovePending=false
let toastUntil=0
// 第 65 輪：即時戰況日誌可追溯。原本只留最近 10 條、沒有時間，
// 連續相同提示（例如資源不足連點）還會把警報洗掉；改為記錄對局
// 時間、30 秒內連續相同訊息合併計數、保留 30 條。
type BattleMessage={text:string;at:number;count:number}
let battleMessages:BattleMessage[]=[],battleLogUnread=0,battleAlertLoggedUntil=0
const battleReportThrottle=new Map<string,number>()
const chatRateLimiter=createChatRateLimit()
let p2pReplayRequestId='',p2pReplayRequestTimeout=0,p2pReplayTransfer:{id:string;parts:Array<string|undefined>;received:number;length:number;timer:number}|null=null
const activeP2PReplayExports=new Set<string>()
const P2P_REPLAY_CHUNK_SIZE=32_768,P2P_REPLAY_MAX_CHARS=8_000_000
let islandWoodImportSequence=0,activeIslandWoodImport=0
let touchGesture:{x:number;y:number;lastX:number;lastY:number;moved:boolean;minimap:boolean}|null=null
let pinchState:{distance:number;midpoint:Point}|null=null
let lastTouchTap:{x:number;y:number;time:number}|null=null
let patrolCommandPending=false,guardCommandPending=false,demolishCommandPending=false,nuclearStrikePending=false,globalNuclearAlertUntil=0,lastP2PGlobalAlertAt=0,p2pGlobalAlertWasActive=false
// 第 78 輪：空襲警報橫幅資訊正確化（只改 main.ts，不新增按鈕）。
let airRaidAlertActive=false,airRaidAlertSince=0,airRaidCopyUpdatedAt=0
// 第 19 輪：命令快捷鍵一致性與多選組成（P/G 需先選作戰部隊、
// Shift+數字加入編隊、編隊全滅提示、多選顯示兵種組成）。
// 第 18 輪：命令模式持續標示。巡邏/守衛/拆除/建造開啟後原本只有
// 短暫 toast，消失後看不出還在模式中，右鍵容易下錯命令；改用既有
// #hint 持續顯示目前模式與取消方式，並同步按鈕狀態與戰場游標。
function syncCommandModeUi(){
  const hint=document.getElementById('hint');if(!hint)return
  // 第 102 輪：命令模式持續提示補齊（只改 main.ts，不新增按鈕）。
  // 原本建造／巡邏／守衛／拆除有持續提示，核打擊與教學攻擊移動
  // 只有短暫 toast 或按鈕文字，消失後看不出還在模式中，左鍵容易
  // 誤指定爆心。本輪把兩種模式也納入既有 #hint 持續顯示，並同步
  // 停留／朗讀全文。全部本機顯示文字，不改命令、平衡與同步格式。
  const mode=nuclearStrikePending?'nuclear':buildMode?'build':demolishCommandPending?'demolish':patrolCommandPending?'patrol':guardCommandPending?'guard':tutorialAttackMovePending?'tutorial-attack-move':null
  const click=touchControls?'點地面':'右鍵點地面'
  const label=!mode?'':mode==='nuclear'?`核打擊模式：${touchControls?'點地面':'左鍵點地面'}指定核彈爆心${touchControls?'':'，右鍵只指定飛行航點'}；按「取消核打擊」${touchControls?'':'或 Esc'}取消`:mode==='build'?(wallLineStart?`建造模式：${BUILDING_NAMES[buildMode!]}牆線起點已標定，${touchControls?'點終點配置':'左鍵點終點配置，Shift+點終點接續拉下一段'}，右鍵或 Esc 取消`:`建造模式：${BUILDING_NAMES[buildMode!]}，${touchControls?'點地面選位置':'左鍵選位置，Shift+左鍵連續建造'}，右鍵或 Esc 取消`):mode==='demolish'?`拆除模式：${click}一座己方建築，主城不能拆除；Esc 取消`:mode==='patrol'?`巡邏模式：${click}指定路線終點；Esc 取消`:mode==='guard'?`守衛模式：${click}指定防守位置；Esc 取消`:`教學攻擊移動模式：${touchControls?'點練習主城':'右鍵點練習主城'}下令，步兵會沿路接戰；再按「指定攻擊移動」取消`
  if(hint.textContent!==label)hint.textContent=label
  const hintInfo=label?`命令模式資訊：${label}。這行提示會持續顯示直到下令或取消，不會自己消失。`:''
  if(hint.title!==hintInfo){hint.title=hintInfo;if(hintInfo)hint.setAttribute('aria-label',hintInfo);else hint.removeAttribute('aria-label')}
  hint.classList.toggle('hidden',!mode)
  hint.setAttribute('role','status');hint.setAttribute('aria-live','polite')
  canvas.classList.toggle('mode-build',mode==='build')
  canvas.classList.toggle('mode-patrol',mode==='patrol')
  canvas.classList.toggle('mode-guard',mode==='guard')
  canvas.classList.toggle('mode-demolish',mode==='demolish')
  const patrolButton=document.querySelector<HTMLButtonElement>('[data-behavior="patrol"]')
  if(patrolButton){patrolButton.classList.toggle('pending',patrolCommandPending);patrolButton.setAttribute('aria-pressed',String(patrolCommandPending))}
  const demolishButton=document.querySelector<HTMLButtonElement>('[data-demolish-mode]')
  if(demolishButton){demolishButton.classList.toggle('pending',demolishCommandPending);demolishButton.setAttribute('aria-pressed',String(demolishCommandPending))}
}

const keys=new Set<string>()
const groups:Record<string,number[]>={}
function clearControlGroups(){for(const key of Object.keys(groups))delete groups[key]}

function battleLogTime(seconds:number){const total=Math.max(0,Math.floor(seconds)),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60,mm=h?String(m).padStart(2,'0'):String(m),ss=String(s).padStart(2,'0');return h?`${h}:${mm}:${ss}`:`${mm}:${ss}`}
function renderBattleLog(){const log=document.getElementById('battle-message-log');if(!log)return;if(!battleMessages.length){const item=document.createElement('div');item.textContent='尚無戰況訊息：操作提示、警報與聊天通知會依對局時間記錄在這裡。';log.replaceChildren(item);return}log.replaceChildren(...battleMessages.map(entry=>{const item=document.createElement('div'),label=`[${battleLogTime(entry.at)}] ${entry.text}${entry.count>1?`（×${entry.count}）`:''}`;item.textContent=label;item.title=label;return item}))}
function syncBattleLogButton(){const button=document.getElementById('battle-log-toggle');if(!button)return;button.textContent=battleLogUnread?`即時戰況（${battleLogUnread}）`:'即時戰況';const open=button.getAttribute('aria-expanded')==='true';button.setAttribute('aria-label',`即時戰況，共 ${battleMessages.length} 條${battleLogUnread?`，未讀 ${battleLogUnread} 條`:''}，點按${open?'收起':'展開'}`);button.title=`即時戰況：保留最近 30 條，含對局時間；連續相同訊息會合併計數${battleLogUnread?`；未讀 ${battleLogUnread} 條`:''}`}
function recordBattleMessage(message:string){if(!game||!started)return;const log=document.getElementById('battle-message-log'),open=Boolean(log&&!log.classList.contains('hidden')),latest=battleMessages[0],merged=Boolean(latest&&latest.text===message&&game.time-latest.at<=30);if(merged&&latest){latest.count++;latest.at=game.time}else{battleMessages.unshift({text:message,at:game.time,count:1});battleMessages=battleMessages.slice(0,30)}renderBattleLog();if(!open&&!merged)battleLogUnread=Math.min(99,battleLogUnread+1);syncBattleLogButton()}
function clearBattleMessages(){alertHistory=[];alertCursor=-1;battleMessages=[];battleLogUnread=0;battleAlertLoggedUntil=0;battleReportThrottle.clear();renderBattleLog();syncBattleLogButton();document.getElementById('battle-log-toggle')?.setAttribute('aria-expanded','false');document.getElementById('battle-message-log')?.classList.add('hidden')}
function toast(message:string){recordBattleMessage(message);const el=document.getElementById('toast')!;el.textContent=message;el.classList.remove('hidden');toastUntil=performance.now()+Math.min(7000,2800+message.length*90)}
function reportCombatEvent(event:Partial<BattleEvent>){
  if(!game||!started||(event.type!=='hit'&&event.type!=='blast')||event.x===undefined||event.y===undefined||event.team===undefined||!event.unitType)return
  type CombatTarget={entity:UnitState|BuildingState;kind:'unit'|'building';distance:number}
  const point={x:event.x,y:event.y}
  let nearest:CombatTarget|undefined
  if(event.targetId!==undefined){
    const liveBuilding=game.buildings.find(item=>item.id===event.targetId),liveUnit=game.units.find(item=>item.id===event.targetId)
    const live=event.targetKind==='building'?liveBuilding:event.targetKind==='unit'?liveUnit:liveUnit??liveBuilding
    if(live)nearest={entity:live,kind:'queue'in live?'building':'unit',distance:0}
    else if(event.targetTeam!==undefined&&event.targetType!==undefined&&event.targetKind==='building')nearest={entity:{id:event.targetId,team:event.targetTeam,type:event.targetType as BuildingType,x:event.x,y:event.y,hp:0,maxHp:0,progress:1,queue:[]},kind:'building',distance:0}
    else if(event.targetTeam!==undefined&&event.targetType!==undefined&&event.targetKind==='unit')nearest={entity:{id:event.targetId,team:event.targetTeam,type:event.targetType as UnitType,x:event.x,y:event.y,hp:0,maxHp:0} as UnitState,kind:'unit',distance:0}
  }
  if(!nearest){
    const candidates:CombatTarget[]=[
      ...game.units.filter(item=>!game!.isAlly(event.team!,item.team)&&(!event.targetDomain||UNIT[item.type].domain===event.targetDomain)).map(entity=>({entity,kind:'unit' as const,distance:Math.hypot(entity.x-point.x,entity.y-point.y)})),
      ...game.buildings.filter(item=>event.targetDomain==='land'&&!game!.isAlly(event.team!,item.team)).map(entity=>({entity,kind:'building' as const,distance:Math.hypot(entity.x-point.x,entity.y-point.y)})),
    ].sort((a,b)=>a.distance-b.distance||a.entity.id-b.entity.id)
    nearest=candidates[0]
  }
  if(!nearest||nearest.distance>90)return
  const target=nearest.entity,now=performance.now(),key=`${event.team}:${event.unitType}:${nearest.kind}:${target.id}`
  if(now-(battleReportThrottle.get(key)??-Infinity)<6500)return
  battleReportThrottle.set(key,now)
  if(battleReportThrottle.size>240)for(const [oldKey,lastAt] of battleReportThrottle)if(now-lastAt>30_000)battleReportThrottle.delete(oldKey)
  const attackerSide=event.team===playerTeam?'我方':`${game.playerNames[event.team]??`隊伍 ${event.team+1}`}隊`,targetTeam=target.team,targetFriendly=game.isAlly(playerTeam,targetTeam),targetSide=targetTeam===playerTeam?'我方':targetFriendly?`${game.playerNames[targetTeam]??`隊伍 ${targetTeam+1}`}盟軍`:`${game.playerNames[targetTeam]??`隊伍 ${targetTeam+1}`}隊`,attackerType=event.unitType==='tower'?'防禦塔':UNIT_NAMES[event.unitType],targetType=nearest.kind==='building'?BUILDING_NAMES[(nearest.entity as BuildingState).type]:UNIT_NAMES[(nearest.entity as UnitState).type],destroyed=target.hp<=0
  const message=targetFriendly&&event.team!==playerTeam?destroyed?`警報：${targetSide}${targetType}遭${attackerSide}${attackerType}摧毀`:`警報：${targetSide}${targetType}正遭${attackerSide}${attackerType}攻擊`:`${attackerSide}${attackerType}${destroyed?'摧毀':'攻擊'}${targetSide}${targetType}`
  if(targetFriendly&&event.team!==playerTeam)toast(message);else recordBattleMessage(message)
}
function reportGlobalNuclearAlert(seconds:number){if(seconds<=0||performance.now()<battleAlertLoggedUntil)return;battleAlertLoggedUntil=performance.now()+seconds*1000+1500;recordBattleMessage(`全圖核警報：B-2 打擊倒數 ${seconds} 秒，落點情報未公開`)}
// 警報巡覽：保留最近 8 個不同位置的警報（同類同區合併並更新時間），
// 空白鍵依序跳到較舊的警報、Shift+空白鍵往回跳，多線同時受攻不會只剩最後一筆。
type AlertPoint={x:number;y:number;label:string;at:number}
let alertHistory:AlertPoint[]=[],alertCursor=-1
function pushAlert(x:number,y:number,label:string){
  const now=performance.now()
  alertHistory=alertHistory.filter(a=>now-a.at<120_000&&!(a.label===label&&Math.hypot(a.x-x,a.y-y)<260))
  alertHistory.unshift({x,y,label,at:now});alertHistory=alertHistory.slice(0,8);alertCursor=-1
}
function recordAlertEvent(event:Partial<BattleEvent>){
  if(!game||!started||replayMode)return
  const hasPoint=Number.isFinite(event.x)&&Number.isFinite(event.y)
  if((event.type==='hit'||event.type==='blast')&&hasPoint&&event.targetTeam!==undefined&&game.isAlly(playerTeam,event.targetTeam))
    pushAlert(event.x!,event.y!,event.targetKind==='building'?'我方建築正遭受攻擊':'我方部隊正遭受攻擊')
  else if(event.type==='air-raid'&&event.team===playerTeam){
    const threats=game.units.filter(u=>u.hp>0&&!game!.isAlly(playerTeam,u.team)&&UNIT[u.type].domain==='air')
    const anchors=game.buildings.filter(b=>b.hp>0&&game!.isAlly(playerTeam,b.team))
    let best:{x:number;y:number}|null=null,bestDistance=Infinity
    for(const threat of threats)for(const anchor of anchors){const d=Math.hypot(threat.x-anchor.x,threat.y-anchor.y);if(d<bestDistance){bestDistance=d;best={x:threat.x,y:threat.y}}}
    if(best)pushAlert(best.x,best.y,'空襲警報：敵機接近我方據點')
  }
  else if((event.type==='nuclear-warning'||event.type==='nuclear-detected')&&hasPoint&&event.team!==undefined&&game.isAlly(playerTeam,event.team))
    pushAlert(event.x!,event.y!,event.type==='nuclear-detected'?'核打擊航線警報':'核彈來襲警報')
  else if(event.type==='nuclear-explosion'&&hasPoint)
    pushAlert(event.x!,event.y!,'核爆發生位置')
}
function jumpToAlert(reverse=false){
  if(!game)return
  const now=performance.now();alertHistory=alertHistory.filter(a=>now-a.at<120_000)
  if(!alertHistory.length){alertCursor=-1;toast('目前沒有警報位置可跳轉（警報保留 2 分鐘）');return}
  alertCursor=reverse?(alertCursor<=0?alertHistory.length-1:alertCursor-1):(alertCursor+1)%alertHistory.length
  const alert=alertHistory[alertCursor],age=Math.max(0,Math.round((now-alert.at)/1000))
  renderer.center(alert.x,alert.y)
  toast(`警報 ${alertCursor+1}／${alertHistory.length}：${alert.label}（${age} 秒前${alertHistory.length>1?'，再按空白鍵看下一處':''}）`)
}
// 第 84 輪：房間聊天室資訊正確化（只改 main.ts，不新增按鈕）。
// 原本聊天室開關、收件對象、輸入框與送出按鈕都沒有停留／朗讀
// 說明：看不出有幾則未讀、目前是傳給所有真人還是私訊給誰、
// 房間裡有幾名真人可收訊息、訊息最多幾字、靜音與重試的後果。
// 本輪補齊：開關寫開合與未讀數；收件對象寫目前對象與可私訊
// 人數並明說 AI 不會收到；輸入框寫字數上限與目前字數；送出
// 寫收件人；靜音／重試／通知按鈕寫後果。全部本機顯示文字，
// 不改聊天、平衡與同步格式。
function syncChatInfo(){
  const panel=document.getElementById('chat-panel')!,toggle=document.getElementById('chat-toggle') as HTMLButtonElement,open=!panel.classList.contains('hidden')
  toggle.setAttribute('aria-expanded',String(open))
  const toggleText=open?`聊天室已開啟${unreadChat?`，有 ${unreadChat} 則未讀訊息`:''}：再按一次或按 Esc 收起，不會離開房間，也不會影響戰局。`:`聊天室已收起：${unreadChat?`有 ${unreadChat} 則未讀訊息，點開查看`:'目前沒有未讀訊息'}；點開可傳訊息給房間內的真人玩家。`
  if(toggle.title!==toggleText){toggle.title=toggleText;toggle.setAttribute('aria-label',toggleText)}
  const select=document.getElementById('chat-recipient') as HTMLSelectElement,input=document.getElementById('chat-input') as HTMLInputElement,send=document.querySelector<HTMLButtonElement>('#chat-form button[type="submit"]')!
  const isPrivate=select.value!=='all',recipientName=isPrivate?chatTeamName(Number(select.value)):'所有真人玩家',humans=Math.max(0,select.options.length-1)
  const selectText=`聊天收件對象：目前${isPrivate?`私訊給 ${recipientName}，只有對方看得到`:'傳給所有真人玩家'}；房間內可私訊的真人玩家 ${humans} 名${humans===0?'，目前沒有其他真人玩家可收訊息':''}。AI 不會收到聊天訊息。`
  if(select.title!==selectText){select.title=selectText;select.setAttribute('aria-label',selectText)}
  const inputText=`輸入聊天訊息（最多 240 字，目前 ${input.value.length} 字）：按 Enter 送出給${recipientName}；按 ↑ 可叫回上一則送出的訊息。`
  if(input.title!==inputText){input.title=inputText;input.setAttribute('aria-label',inputText)}
  const sendText=input.value.trim()?`送出訊息給${recipientName}；送出後下方會顯示送達人數，尚未全員確認時可按「重試」。`:`送出：先輸入訊息，再送給${recipientName}。`
  if(send.title!==sendText){send.title=sendText;send.setAttribute('aria-label',sendText)}
  const heading=document.querySelector<HTMLElement>('#chat-panel .chat-heading')!
  const mutedCount=chatRoomMutes().size
  const headingText=`房間文字聊天：只保留最近 60 則訊息${mutedCount?`；目前已靜音 ${mutedCount} 名玩家，他們的訊息會顯示「訊息已靜音」`:'；在訊息旁可靜音單一玩家'}。`
  if(heading.title!==headingText){heading.title=headingText;heading.setAttribute('aria-label',headingText)}
  const view=document.getElementById('chat-notice-view') as HTMLButtonElement,dismiss=document.getElementById('chat-notice-dismiss') as HTMLButtonElement
  const viewText='查看聊天訊息：開啟聊天室並標記已讀。',dismissText='關閉聊天通知：只關掉這則提醒，訊息仍留在聊天室，未讀數不變。'
  if(view.title!==viewText){view.title=viewText;view.setAttribute('aria-label',viewText)}
  if(dismiss.title!==dismissText){dismiss.title=dismissText;dismiss.setAttribute('aria-label',dismissText)}
}
function syncChatUnread(){const button=document.getElementById('chat-toggle')!;button.textContent=unreadChat?`聊天室（${unreadChat}）`:'聊天室';document.getElementById('chat-log')!.setAttribute('aria-live',document.getElementById('chat-panel')!.classList.contains('hidden')?'off':'polite');syncChatInfo()}
function markChatRead(){unreadChat=0;document.getElementById('chat-notice')!.classList.add('hidden');window.clearTimeout(chatNoticeTimer);syncChatUnread()}
function resetChatRoom(){document.getElementById('chat-log')!.replaceChildren();document.getElementById('chat-panel')!.classList.add('hidden');document.getElementById('chat-toggle')!.setAttribute('aria-expanded','false');chatDock.classList.remove('open');for(const delivery of chatDeliveries.values())window.clearTimeout(delivery.timer);chatDeliveries.clear();completedChatDeliveries.clear();authorityChatAcks.clear();seenChatMessages.clear();unreadChat=0;markChatRead()}
function chatTeamName(team:number){return lobbyPlayers.find(player=>player.team===team)?.nickname||game?.playerNames[team]||`玩家 ${team+1}`}
function refreshChatRecipients(){const select=document.getElementById('chat-recipient') as HTMLSelectElement,previous=select.value,teams=network.role==='host'&&!network.authoritative?[...hostHumans.values()]:lobbyPlayers.filter(player=>player.connected&&player.team!==playerTeam).map(player=>player.team);select.replaceChildren(new Option('所有真人玩家','all'),... [...new Set(teams)].filter(team=>Number.isInteger(team)&&team!==playerTeam).sort((a,b)=>a-b).map(team=>new Option(`私訊：${chatTeamName(team)}`,String(team))));select.value=Array.from(select.options).some(option=>option.value===previous)?previous:'all';syncChatInfo()}
function chatRoomMutes(){const key=network.code||'local';let muted=mutedChatSeats.get(key);if(!muted){muted=new Set();mutedChatSeats.set(key,muted)}return muted}
function chatSeatMuted(team:number){return chatRoomMutes().has(team)}
function updateChatMuteRows(team:number){document.querySelectorAll<HTMLElement>(`#chat-log [data-chat-sender-team="${team}"]`).forEach(row=>{const body=row.querySelector<HTMLElement>('.chat-body'),button=row.querySelector<HTMLButtonElement>('[data-chat-mute-team]');if(body)body.textContent=chatSeatMuted(team)?'訊息已靜音':chatBodies.get(body)??'';if(button){button.textContent=chatSeatMuted(team)?'解除靜音':'靜音此玩家';button.setAttribute('aria-pressed',String(chatSeatMuted(team)));const muteText=chatSeatMuted(team)?`解除靜音 ${chatTeamName(team)}：之後他的房間訊息會正常顯示。`:`靜音 ${chatTeamName(team)}：之後他的房間訊息只顯示「訊息已靜音」，不影響對方遊玩，也不會通知對方。`;button.title=muteText;button.setAttribute('aria-label',muteText)}})}
function toggleChatMute(team:number){if(!Number.isInteger(team)||team===playerTeam)return;const muted=chatRoomMutes();if(muted.has(team))muted.delete(team);else muted.add(team);updateChatMuteRows(team);syncChatInfo();toast(muted.has(team)?`已靜音 ${chatTeamName(team)} 的房間訊息`:`已解除 ${chatTeamName(team)} 靜音`)}
function addChatMessage(nickname:string,text:string,incoming=false,senderTeam?:number,messageId?:string,deliveryText?:string,recipientTeam?:number){if(messageId&&seenChatMessages.has(messageId))return false;if(messageId){seenChatMessages.add(messageId);if(seenChatMessages.size>500)seenChatMessages.delete(seenChatMessages.values().next().value!)}const muted=incoming&&senderTeam!==undefined&&senderTeam!==playerTeam&&chatSeatMuted(senderTeam),log=document.getElementById('chat-log')!,row=document.createElement('p');row.className=recipientTeam===undefined?'chat-message':'chat-message private-message';if(messageId)row.dataset.messageId=messageId;if(incoming&&senderTeam!==undefined&&senderTeam!==playerTeam)row.dataset.chatSenderTeam=String(senderTeam);const name=document.createElement('strong');name.textContent=nickname.slice(0,16);const body=document.createElement('span');body.className='chat-body';chatBodies.set(body,text.slice(0,240));body.textContent=muted?'訊息已靜音':text.slice(0,240);row.append(name,body);if(incoming&&senderTeam!==undefined&&senderTeam!==playerTeam){const mute=document.createElement('button');mute.type='button';mute.className='chat-mute-toggle';mute.dataset.chatMuteTeam=String(senderTeam);mute.textContent=muted?'解除靜音':'靜音此玩家';mute.setAttribute('aria-pressed',String(muted));mute.title=muted?`解除靜音 ${nickname.slice(0,16)}：之後他的房間訊息會正常顯示。`:`靜音 ${nickname.slice(0,16)}：之後他的房間訊息只顯示「訊息已靜音」，不影響對方遊玩，也不會通知對方。`;mute.setAttribute('aria-label',mute.title);row.append(mute)}if(recipientTeam!==undefined){const privateTag=document.createElement('small');privateTag.className='chat-private-tag';privateTag.textContent=senderTeam===playerTeam?`私訊給 ${chatTeamName(recipientTeam)}`:'私訊';row.append(privateTag)}if(deliveryText){const delivery=document.createElement('small');delivery.className='chat-delivery';delivery.textContent=deliveryText;row.append(delivery)}log.append(row);while(log.childElementCount>60){const removed=log.firstElementChild as HTMLElement|null;const removedId=removed?.dataset.messageId;if(removedId){const pending=chatDeliveries.get(removedId);if(pending)window.clearTimeout(pending.timer);chatDeliveries.delete(removedId);authorityChatAcks.delete(removedId)}removed?.remove()}log.scrollTop=log.scrollHeight;if(incoming&&senderTeam!==playerTeam&&!muted){const notice=recipientTeam===undefined?`聊天室收到 ${nickname.slice(0,16)} 的訊息`:`收到 ${nickname.slice(0,16)} 的私訊`;if(started)recordBattleMessage(notice);const panel=document.getElementById('chat-panel')!;if(!panel.classList.contains('hidden')&&document.visibilityState==='visible'){markChatRead();return true}unreadChat++;syncChatUnread();document.getElementById('chat-notice-copy')!.textContent=recipientTeam===undefined?`${nickname.slice(0,16)}：${text.slice(0,100)}`:`私訊｜${nickname.slice(0,16)}：${text.slice(0,100)}`;document.getElementById('chat-notice')!.classList.remove('hidden');window.clearTimeout(chatNoticeTimer);chatNoticeTimer=window.setTimeout(()=>document.getElementById('chat-notice')!.classList.add('hidden'),5000)}return true}
function chatStatusNode(messageId:string){return document.querySelector<HTMLElement>(`#chat-log [data-message-id="${CSS.escape(messageId)}"] .chat-delivery`)}
function setChatDeliveryStatus(messageId:string,delivered:number,total:number,complete=false){const node=chatStatusNode(messageId);if(node)node.textContent=complete?`已送達 ${delivered}/${total}`:delivered?`已送達 ${delivered}/${total} · 等待中`:'傳送中';const pending=chatDeliveries.get(messageId);if(pending){pending.total=total;if(complete){window.clearTimeout(pending.timer);pending.timer=0;return}window.clearTimeout(pending.timer);pending.timer=window.setTimeout(()=>{const status=chatStatusNode(messageId);if(!status)return;status.textContent=delivered?`已送達 ${delivered}/${total}，尚未全員確認`:'已送出，尚未確認';if(!status.parentElement?.querySelector('[data-chat-retry]')){const retry=document.createElement('button');retry.type='button';retry.dataset.chatRetry=messageId;retry.textContent='重試';retry.className='chat-retry';retry.title='重試傳送這則訊息：只重送給尚未確認收到的人，不會重複顯示已收到的訊息。';retry.setAttribute('aria-label',retry.title);status.after(retry)}},5000)}}
function addChatDelivery(packet:ChatPacket,total:number,targets:number[],sourcePeerId?:string,acked:number[]=[]){while(chatDeliveries.size>=500){const oldest=chatDeliveries.entries().next().value as [string,ChatDelivery]|undefined;if(!oldest)break;window.clearTimeout(oldest[1].timer);chatDeliveries.delete(oldest[0])}const delivery:ChatDelivery={packet,total:Math.max(1,total),targets:new Set(targets),acked:new Set(acked),sourcePeerId,timer:0};chatDeliveries.set(packet.messageId,delivery);setChatDeliveryStatus(packet.messageId,delivery.acked.size,delivery.total,delivery.acked.size>=delivery.total);return delivery}
function finishHostChatDelivery(messageId:string,delivery:ChatDelivery){const delivered=delivery.acked.size,complete=delivered>=delivery.total;setChatDeliveryStatus(messageId,delivered,delivery.total,complete);if(delivery.sourcePeerId)network.send({type:'chat-status',messageId,delivered,total:delivery.total,complete},delivery.sourcePeerId);if(complete){chatDeliveries.delete(messageId);if(delivery.sourcePeerId){completedChatDeliveries.set(messageId,{sourcePeerId:delivery.sourcePeerId,team:delivery.packet.team,text:delivery.packet.text,...(delivery.packet.toTeam===undefined?{}:{toTeam:delivery.packet.toTeam}),delivered,total:delivery.total});while(completedChatDeliveries.size>500)completedChatDeliveries.delete(completedChatDeliveries.keys().next().value!)}}}
function retryChatDelivery(messageId:string){const delivery=chatDeliveries.get(messageId);if(!delivery)return;window.clearTimeout(delivery.timer);if(network.role==='host'&&!network.authoritative){for(const [peerId,team] of hostHumans)if(delivery.targets.has(team)&&!delivery.acked.has(team))network.send(delivery.packet,peerId)}else network.send(delivery.packet);setChatDeliveryStatus(messageId,delivery.acked.size,delivery.total,false)}
document.getElementById('chat-log')!.addEventListener('click',event=>{const target=event.target as HTMLElement,muteTeam=target.closest<HTMLButtonElement>('[data-chat-mute-team]')?.dataset.chatMuteTeam;if(muteTeam!==undefined){toggleChatMute(Number(muteTeam));return}const messageId=target.closest<HTMLButtonElement>('[data-chat-retry]')?.dataset.chatRetry;if(messageId)retryChatDelivery(messageId)})
function newChatMessageId(){return `${Date.now().toString(36)}-${(++chatMessageSequence).toString(36)}-${crypto.randomUUID()}`}
const replicatedAudioTypes=new Set<BattleEvent['type']>(['work','shot','hit','blast','heal','hoof','recycle','air-raid','air-raid-clear','nuclear-detected','nuclear-warning','nuclear-global-alert','nuclear-explosion'])
function showGlobalNuclearAlert(seconds=NUCLEAR_COUNTDOWN_SECONDS){globalNuclearAlertUntil=seconds>0?performance.now()+seconds*1000:0}
function canReceiveBattleAudio(event:Partial<BattleEvent>,team:Team){if(event.type==='nuclear-global-alert')return true;if(event.type==='nuclear-warning'||event.type==='nuclear-detected')return event.team!==undefined&&game?.isAlly(team,event.team)===true;if(event.team===team)return true;return Number.isFinite(event.x)&&Number.isFinite(event.y)&&game?.isVisible(team,{x:event.x!,y:event.y!})===true}
function relayBattleAudio(event:BattleEvent){if(!replicatedAudioTypes.has(event.type))return;for(const [peerId,team] of hostHumans)if(canReceiveBattleAudio(event,team))network.send({type:'battle-audio',event,roundId},peerId)}
// 第 78 輪：空襲警報橫幅原本文字固定，看不出幾架轟炸機、威脅哪裡、
// 防空洞還能收幾人；線上訪客收到複寫事件時甚至不顯示橫幅。改為依目前
// 戰況即時寫明（只用已可見敵機，不洩漏迷霧情報），解除時提示可撤出。
function setAirRaidAlert(active:boolean){
  const banner=document.getElementById('air-raid-banner')!
  if(active&&!airRaidAlertActive){airRaidAlertSince=performance.now();airRaidCopyUpdatedAt=0}
  airRaidAlertActive=active
  banner.classList.toggle('hidden',!active)
  if(active)refreshAirRaidBanner(true)
}
function refreshAirRaidBanner(force=false){
  if(!airRaidAlertActive||!game)return
  const now=performance.now()
  if(!force&&now-airRaidCopyUpdatedAt<2000)return
  airRaidCopyUpdatedAt=now
  const banner=document.getElementById('air-raid-banner')!,copy=document.getElementById('air-raid-copy')!
  const anchors=game.buildings.filter(b=>b.hp>0&&game!.isAlly(playerTeam,b.team))
  const workers=game.units.filter(u=>u.hp>0&&u.team===playerTeam&&u.type==='worker'&&!u.healer&&u.shelteredIn===undefined&&u.embarkedOn===null)
  const bombers=game.units.filter(u=>u.hp>0&&u.type==='bomber'&&!game!.isAlly(playerTeam,u.team)&&game!.isVisible(playerTeam,u)&&u.embarkedOn===null&&u.shelteredIn===undefined)
  let nearest:{name:string;distance:number}|null=null
  for(const bomber of bombers)for(const anchor of anchors){const d=Math.hypot(bomber.x-anchor.x,bomber.y-anchor.y);if(!nearest||d<nearest.distance)nearest={name:BUILDING_NAMES[anchor.type],distance:d}}
  for(const bomber of bombers)for(const worker of workers){const d=Math.hypot(bomber.x-worker.x,bomber.y-worker.y);if(!nearest||d<nearest.distance)nearest={name:'拓荒者',distance:d}}
  const shelters=game.buildings.filter(b=>b.hp>0&&b.team===playerTeam&&b.type==='shelter'&&b.progress>=1)
  const sheltered=game.units.filter(u=>u.hp>0&&u.shelteredIn!==undefined&&shelters.some(s=>s.id===u.shelteredIn)).length
  const capacity=shelters.length*8,free=Math.max(0,capacity-sheltered)
  const aa=game.units.filter(u=>u.hp>0&&u.team===playerTeam&&(u.type==='aa-vehicle'||u.type==='interceptor')&&u.embarkedOn===null&&u.shelteredIn===undefined).length
  const waited=Math.max(0,Math.floor((now-airRaidAlertSince)/1000))
  const threatText=bombers.length?`可見敵方轟炸機 ${bombers.length} 架${nearest?`，最近一架距${nearest.name}約 ${Math.round(nearest.distance)}（世界單位）`:''}`:'敵機威脅中（目前看不到轟炸機位置）'
  const shelterText=shelters.length?`防空洞 ${shelters.length} 座，已避難 ${sheltered}／${capacity} 人，還可收 ${free} 人${free===0?'（已滿）':''}，選拓荒者點防空洞進入（V 巡覽防空洞）`:'目前沒有完工防空洞，拓荒者先遠離敵機'
  const aaText=aa?`我方防空單位 ${aa} 個（防空砲車／截擊機）`:'我方目前沒有防空砲車或截擊機'
  const text=`${threatText} · ${shelterText} · ${aaText} · 警報已持續 ${waited} 秒，威脅消失約 5 秒後自動解除`
  if(copy.textContent!==text)copy.textContent=text
  banner.title='空襲警報：'+text+'。按空白鍵跳到警報位置，Alt+A 巡覽防空砲車，Alt+X 巡覽空軍。'
  banner.setAttribute('aria-label',banner.title)
}
function playReplicatedBattleAudio(value:unknown){if(Array.isArray(value)){for(const event of value)playReplicatedBattleAudio(event);return}if(!value||typeof value!=='object')return;const event=value as Partial<BattleEvent>;recordAlertEvent(event);if(event.type==='nuclear-explosion')nuclearResultReadyAt=Math.max(nuclearResultReadyAt,performance.now()+NUCLEAR_BLAST_DURATION_SECONDS*1000);if(!canReceiveBattleAudio(event,playerTeam))return;reportCombatEvent(event);if(event.type==='nuclear-global-alert'){const seconds=Number.isInteger(event.countdownSeconds)?Math.max(0,Math.min(NUCLEAR_COUNTDOWN_SECONDS,event.countdownSeconds!)):NUCLEAR_COUNTDOWN_SECONDS;showGlobalNuclearAlert(seconds);reportGlobalNuclearAlert(seconds)}if(event.type==='air-raid'&&event.team===playerTeam){setAirRaidAlert(true);toast(event.message??'空襲警報：敵機接近！請疏散人員。')}if(event.type==='air-raid-clear'&&event.team===playerTeam){setAirRaidAlert(false);toast('空襲警報解除：防空洞裡的拓荒者可按「撤出避難人員」回去工作（V 巡覽防空洞）')}if((event.type==='nuclear-warning'||event.type==='nuclear-detected')&&event.team!==undefined&&game?.isAlly(playerTeam,event.team))toast(event.message??(event.type==='nuclear-detected'?'偵測到 B-2 核打擊航線':'核彈來襲：攔截 B-2！'));if(event.type==='nuclear-explosion')toast(event.message??'核爆發生');if(typeof event.type==='string'&&replicatedAudioTypes.has(event.type as BattleEvent['type']))audio.play(event as BattleEvent)}
function relayP2PGlobalNuclearState(now:number){if(!game||!online||network.role!=='host'||network.authoritative)return;const countdowns=game.winner===null&&!game.draw?game.units.filter(unit=>unit.type==='b2'&&unit.nuclearCountdown!==undefined&&unit.nuclearCountdown>0).map(unit=>unit.nuclearCountdown!):[],remaining=countdowns.length?Math.ceil(Math.min(...countdowns)):0;if(remaining>0){if(!p2pGlobalAlertWasActive||now-lastP2PGlobalAlertAt>=1000){const event:BattleEvent={type:'nuclear-global-alert',countdownSeconds:remaining,message:'全圖核警報：B-2 核打擊倒數，落點情報未公開。'};relayBattleAudio(event);showGlobalNuclearAlert(remaining);lastP2PGlobalAlertAt=now}p2pGlobalAlertWasActive=true}else if(p2pGlobalAlertWasActive){relayBattleAudio({type:'nuclear-global-alert',countdownSeconds:0});showGlobalNuclearAlert(0);p2pGlobalAlertWasActive=false;lastP2PGlobalAlertAt=0}}
function rejectChatMessage(messageId:string,message:string){const pending=chatDeliveries.get(messageId);if(pending)window.clearTimeout(pending.timer);chatDeliveries.delete(messageId);const node=chatStatusNode(messageId);if(node)node.textContent=`未送達：${message}`;toast(`私訊未送達：${message}`)}
function sendChatMessage(text:string){const clean=text.trim().slice(0,240);if(!clean||!online)return false;const recipientValue=(document.getElementById('chat-recipient') as HTMLSelectElement).value,recipientTeam=recipientValue==='all'?undefined:Number(recipientValue);if(recipientTeam!==undefined&&(!Number.isInteger(recipientTeam)||recipientTeam===playerTeam)){toast('私訊收件人無效，請重新選擇。');return false}if(network.role==='host'&&!network.authoritative&&!(recipientTeam===undefined?[...hostHumans].length:[...hostHumans.values()].some(team=>team===recipientTeam))){toast(recipientTeam===undefined?'目前沒有可送達的真人玩家；訊息仍保留在輸入框':'收件人已離開房間；私訊仍保留在輸入框');return false}const rate=chatRateLimiter.consume(String(playerTeam),performance.now());if(!rate.allowed){toast(`聊天訊息送得太快，請等 ${Math.max(1,Math.ceil(rate.retryAfterMs/1000))} 秒再傳。`);return false}const messageId=newChatMessageId(),packet:ChatPacket={type:'chat',messageId,nickname:playerNickname(),team:playerTeam,text:clean,...(recipientTeam===undefined?{}:{toTeam:recipientTeam})};if(network.authoritative||network.role==='guest'){if(!network.send(packet)){toast('聊天訊息未送出：連線尚未就緒，訊息仍保留在輸入框');return false}const total=recipientTeam===undefined?Math.max(1,(game?.factions.length??2)-1||network.connectedCount):1;addChatMessage(playerNickname(),clean,false,playerTeam,messageId,'傳送中',recipientTeam);addChatDelivery(packet,total,[],undefined);return true}else if(network.role==='host'){const targets=[...hostHumans.entries()].filter(([,team])=>recipientTeam===undefined||team===recipientTeam),total=targets.length;for(const [peerId] of targets)if(!network.send(packet,peerId)){toast('聊天訊息未送出：收件人連線尚未就緒，訊息仍保留在輸入框');return false}const teams=targets.map(([,team])=>team);addChatMessage(playerNickname(),clean,false,playerTeam,messageId,'傳送中',recipientTeam);addChatDelivery(packet,total,teams);return true}else{toast('請先加入真人房間才能聊天');return false}}
document.getElementById('chat-toggle')!.addEventListener('click',()=>{const panel=document.getElementById('chat-panel')!,button=document.getElementById('chat-toggle')!,opening=panel.classList.contains('hidden');if(opening)refreshChatRecipients();panel.classList.toggle('hidden',!opening);chatDock.classList.toggle('open',opening);button.setAttribute('aria-expanded',String(opening));syncChatUnread();if(opening){markChatRead();(document.getElementById('chat-input') as HTMLInputElement).focus()}})
document.getElementById('chat-notice-view')!.addEventListener('click',()=>{if(document.getElementById('chat-panel')!.classList.contains('hidden'))document.getElementById('chat-toggle')!.dispatchEvent(new MouseEvent('click',{bubbles:true}));else markChatRead()})
document.getElementById('chat-notice-dismiss')!.addEventListener('click',()=>document.getElementById('chat-notice')!.classList.add('hidden'))
document.getElementById('chat-form')!.addEventListener('submit',event=>{event.preventDefault();const input=document.getElementById('chat-input') as HTMLInputElement;if(sendChatMessage(input.value))input.value='';syncChatInfo()})
document.getElementById('chat-recipient')!.addEventListener('change',syncChatInfo)
document.getElementById('chat-input')!.addEventListener('input',syncChatInfo)
syncChatInfo()
// v1.813（A-22）：加入前洽談面板邏輯。洽談不佔席位，接受後才真正加入。
function placePreJoinPanel(){if(started)document.getElementById('game-root')?.append(preJoinPanel);else document.getElementById('public-invites')?.append(preJoinPanel);preJoinPanel.classList.toggle('in-match',started)}
function preJoinLog(){return document.getElementById('prejoin-chat-log')!}
const preJoinMessageBodies=new WeakMap<HTMLElement,string>()

// 第 86 輪：洽談面板資訊正確化（只改 main.ts，不新增按鈕）。
// 原本接受／離開／結束／靜音／檢舉只有文字，看不出按下後果：
// 接受才佔席位、離開不加入、房主結束不影響房間與公開邀請、
// 靜音不會通知對方、檢舉紀錄含什麼、送出後不能再檢舉；
// 輸入框也看不出傳給誰、目前幾字與 5 分鐘逾時規則。
function syncPreJoinPanelInfo(){
  const peer=sanitizePreJoinNickname(preJoinState.peerNickname||preJoinInviteNickname)
  const active=preJoinState.phase==='active'
  const setInfo=(el:Element|null,text:string)=>{if(el){(el as HTMLElement).title=text;el.setAttribute('aria-label',text)}}
  setInfo(document.getElementById('prejoin-chat-accept'),active?`接受邀請並加入：按下才真正加入 ${peer} 的房間並佔席位，之後在房間按「準備開戰」；不是加入房主目前的 AI 戰局，而是重新開始公平 1 對 1。`:'洽談已結束，不能再接受邀請；可關閉面板，重新選擇對手。')
  setInfo(document.getElementById('prejoin-chat-leave'),active?`離開洽談：結束與 ${peer} 的洽談，不加入房間、不佔席位，可重新選擇對手。`:'關閉：收起已結束的洽談面板，可重新選擇對手。')
  setInfo(document.getElementById('prejoin-chat-end'),active?`結束洽談：請 ${peer} 離開洽談；對方尚未加入房間、未佔席位，你的房間與公開邀請不受影響。`:'洽談已結束。')
  setInfo(document.getElementById('prejoin-chat-mute'),preJoinMuted?`解除靜音：重新顯示 ${peer} 的洽談訊息；靜音期間對方仍可傳訊息，也不知道被靜音。`:`靜音對方：${peer} 的訊息只顯示「對方訊息已靜音」，不影響對方，也不會通知對方；可隨時解除。`)
  const category=document.getElementById('prejoin-chat-report-category') as HTMLSelectElement|null
  if(category)setInfo(category,`檢舉原因：目前選「${category.selectedOptions[0]?.textContent??''}」；檢舉紀錄不含聊天內容或原始 IP。`)
  setInfo(document.getElementById('prejoin-chat-report'),preJoinReportSent?'檢舉已送出：同一場洽談只能檢舉一次；可繼續洽談或離開。':active?`檢舉此對話：以目前選的原因檢舉 ${peer}；檢舉紀錄不含聊天內容或原始 IP，送出後不能再檢舉同一場洽談。`:'洽談已結束，不能再檢舉。')
  const input=document.getElementById('prejoin-chat-input') as HTMLInputElement|null
  if(input)setInfo(input,active?`輸入洽談訊息：傳給 ${peer}，最多 240 字，目前 ${input.value.length} 字；Enter 送出，5 分鐘沒有訊息洽談會自動結束。`:'洽談已結束，不能再傳訊息。')
  setInfo(document.querySelector('#prejoin-chat-form button[type="submit"]'),active?`送出：把訊息傳給 ${peer}；洽談不佔房間席位，接受邀請後才真正加入。`:'洽談已結束，不能再送出訊息。')
  setInfo(document.getElementById('prejoin-chat-heading'),active?`公開邀請洽談：正在與 ${peer} 洽談，尚未加入房間、不佔席位；5 分鐘沒有訊息會自動結束，記錄只保留最近 60 則。`:'公開邀請洽談已結束；可關閉面板，重新選擇對手。')
  setInfo(preJoinLog(),`洽談記錄：與 ${peer} 的訊息，只保留最近 60 則。`)
  setInfo(preJoinPanel.querySelector('.prejoin-chat-note'),'洽談不會佔用房間席位；可靜音對方或檢舉不當內容。5 分鐘沒有訊息會自動結束。接受後才真正加入房間。')
}
function updatePreJoinMute(){const button=document.getElementById('prejoin-chat-mute') as HTMLButtonElement;button.textContent=preJoinMuted?'解除靜音':'靜音對方';button.setAttribute('aria-pressed',String(preJoinMuted));preJoinLog().querySelectorAll<HTMLElement>('[data-prejoin-peer="true"] .prejoin-message-body').forEach(body=>{body.textContent=preJoinMuted?'對方訊息已靜音':preJoinMessageBodies.get(body)??''});syncPreJoinPanelInfo()}
function addPreJoinMessage(nickname:string,text:string,incoming=false){const log=preJoinLog(),row=document.createElement('p');row.className='chat-message';if(incoming)row.dataset.prejoinPeer='true';const name=document.createElement('strong');name.textContent=sanitizePreJoinNickname(nickname);const body=document.createElement('span');body.className='prejoin-message-body';const clean=sanitizePreJoinText(text);if(incoming){preJoinMessageBodies.set(body,clean);body.textContent=preJoinMuted?'對方訊息已靜音':clean}else body.textContent=clean;row.append(name,body);log.append(row);while(log.childElementCount>PREJOIN_CHAT_MAX_MESSAGES)log.firstElementChild?.remove();log.scrollTop=log.scrollHeight}
function addPreJoinSystem(text:string){const log=preJoinLog(),row=document.createElement('p');row.className='chat-message prejoin-system';row.textContent=text;log.append(row);while(log.childElementCount>PREJOIN_CHAT_MAX_MESSAGES)log.firstElementChild?.remove();log.scrollTop=log.scrollHeight}
function resetPreJoinModeration(){preJoinMuted=false;preJoinReportSent=false;(document.getElementById('prejoin-chat-report') as HTMLButtonElement).disabled=false;updatePreJoinMute()}
function showPreJoinPanel(focusInput=false){placePreJoinPanel();preJoinPanel.classList.remove('hidden');if(focusInput)(document.getElementById('prejoin-chat-input') as HTMLInputElement).focus()}
function hidePreJoinPanel(){preJoinPanel.classList.add('hidden');document.getElementById('public-invites')?.append(preJoinPanel);preJoinPanel.classList.remove('in-match')}
function setPreJoinInputEnabled(enabled:boolean){(document.getElementById('prejoin-chat-input') as HTMLInputElement).disabled=!enabled;(document.getElementById('prejoin-chat-accept') as HTMLButtonElement).disabled=!enabled;document.querySelector<HTMLButtonElement>('#prejoin-chat-form button[type="submit"]')!.disabled=!enabled}
function setPreJoinStatus(text:string){document.getElementById('prejoin-chat-status')!.textContent=text}
function resetPreJoinTimeout(){window.clearTimeout(preJoinTimeout);if(preJoinState.phase!=='active')return;preJoinTimeout=window.setTimeout(()=>{if(preJoinState.phase!=='active')return;if(preJoinState.role==='host'&&preJoinState.visitorId)network.endPreJoinChat(preJoinState.visitorId,preJoinChatEndCopy('timeout'));else network.closePreJoinChat();endPreJoinLocal('timeout')},PREJOIN_CHAT_TIMEOUT_MS)}
function endPreJoinLocal(reason:PreJoinChatEndReason,message?:string){if(preJoinState.phase==='ended')return;preJoinState=preJoinChatEnd(preJoinState,reason,message);window.clearTimeout(preJoinTimeout);addPreJoinSystem(preJoinState.endMessage);setPreJoinInputEnabled(false);(document.getElementById('prejoin-chat-mute') as HTMLButtonElement).disabled=true;(document.getElementById('prejoin-chat-report') as HTMLButtonElement).disabled=true;(document.getElementById('prejoin-chat-leave') as HTMLButtonElement).textContent='關閉';(document.getElementById('prejoin-chat-accept') as HTMLButtonElement).classList.add('hidden');syncPreJoinPanelInfo()}
async function openPreJoinChat(invite:{code:string;nickname:string}){if(joinAttemptPending)return;if(preJoinState.phase==='active'){network.closePreJoinChat();endPreJoinLocal('declined','已結束上一場洽談。')}preJoinInviteCode=invite.code;preJoinInviteNickname=invite.nickname;try{await network.openPreJoinChat(invite.code,playerNickname(),authConfigured)}catch(error){const message=String(error);status(`洽談無法開始：${message}`);toast(`洽談無法開始：${message}`);return}showPreJoinPanel(true)}
function acceptPreJoinChat(){if(preJoinState.phase!=='active'||preJoinState.role!=='visitor')return;const code=preJoinInviteCode;network.closePreJoinChat();endPreJoinLocal('accepted');hidePreJoinPanel();publicInviteConversationPending=true;publicInviteConversationActive=true;(document.getElementById('room-code') as HTMLInputElement).value=code;document.getElementById('join-room-panel')!.classList.remove('hidden');document.getElementById('join-room')!.dispatchEvent(new MouseEvent('click',{bubbles:true}))}
function leavePreJoinChat(){if(preJoinState.phase==='active'){network.closePreJoinChat();endPreJoinLocal('declined')}hidePreJoinPanel();status('已離開洽談，可重新選擇對手。')}
function endPreJoinChatAsHost(){if(preJoinState.phase!=='active'||preJoinState.role!=='host'||!preJoinState.visitorId)return;network.endPreJoinChat(preJoinState.visitorId);endPreJoinLocal('ended-by-host')}
document.getElementById('prejoin-chat-form')!.addEventListener('submit',event=>{event.preventDefault();const input=document.getElementById('prejoin-chat-input') as HTMLInputElement;const clean=sanitizePreJoinText(input.value);if(!clean||preJoinState.phase!=='active')return;if(preJoinState.role==='host'){if(!preJoinState.visitorId||!network.replyPreJoinChat(preJoinState.visitorId,playerNickname(),clean)){toast('洽談訊息未送出：連線尚未就緒');return}}else if(!network.sendPreJoinChat(clean)){toast('洽談訊息未送出：連線尚未就緒');return}addPreJoinMessage(playerNickname(),clean,false);preJoinState=preJoinChatNoteActivity(preJoinState,Date.now());resetPreJoinTimeout();input.value='';syncPreJoinPanelInfo()})
document.getElementById('prejoin-chat-accept')!.addEventListener('click',acceptPreJoinChat)
document.getElementById('prejoin-chat-leave')!.addEventListener('click',leavePreJoinChat)
document.getElementById('prejoin-chat-end')!.addEventListener('click',endPreJoinChatAsHost)
document.getElementById('prejoin-chat-mute')!.addEventListener('click',()=>{if(preJoinState.phase!=='active')return;preJoinMuted=!preJoinMuted;updatePreJoinMute();toast(preJoinMuted?'已靜音對方的加入前洽談訊息':'已解除對方靜音')})
document.getElementById('prejoin-chat-report')!.addEventListener('click',()=>{if(preJoinState.phase!=='active'||preJoinReportSent)return;const category=(document.getElementById('prejoin-chat-report-category') as HTMLSelectElement).value;if(!network.reportPreJoinChat(preJoinState.visitorId??'',category)){toast('檢舉未送出：洽談連線尚未就緒');return}preJoinReportSent=true;(document.getElementById('prejoin-chat-report') as HTMLButtonElement).disabled=true;addPreJoinSystem('檢舉正在送出；檢舉紀錄不含聊天內容或原始 IP。');toast('檢舉正在送出');syncPreJoinPanelInfo()})
document.getElementById('prejoin-chat-input')!.addEventListener('input',syncPreJoinPanelInfo)
document.getElementById('prejoin-chat-report-category')!.addEventListener('change',syncPreJoinPanelInfo)
function hideToast(t:number){if(t>toastUntil)document.getElementById('toast')!.classList.add('hidden')}
function costText(data:Record<Resource,number>){return (Object.keys(RESOURCE_NAMES) as Resource[]).filter(k=>data[k]>0).map(k=>`${RESOURCE_NAMES[k]} ${data[k]}`).join(' · ')||'免費'}
function eraRequirementText(next:number,pending:RTSGame['eraQueue'][number]){
  // v1.814（盤點 A-23）：條件文字由 upgrade-requirements.ts 的純函數產生，
  // 只做顯示；升級成本、時代順序與阻擋判定仍在 sim.ts，不動。
  const research=game!.researchQueue[playerTeam]
  const cost=ERA_COST[next]??ERA_COST[game!.maxEra]
  return formatEraRequirements({next,nextName:ERAS[next]??ERAS[game!.maxEra],previousEraName:next>1?ERAS[next-1]:ERAS[0],maxEra:game!.maxEra,maxEraName:ERAS[game!.maxEra],nuclearEraEnabled:game!.nuclearEraEnabled,resources:(Object.keys(RESOURCE_NAMES) as Resource[]).filter(resource=>cost[resource]>0).map(resource=>({name:RESOURCE_NAMES[resource],current:game!.wallets[playerTeam][resource],required:cost[resource]})),durationSeconds:ERA_TIME[next]??ERA_TIME[game!.maxEra],researchQueue:research?{name:TECHNOLOGIES[research.tech].name,remainingSeconds:research.remaining}:null,eraQueue:pending?{targetName:ERAS[pending.target],remainingSeconds:pending.remaining,percent:(1-pending.remaining/pending.total)*100}:null,gameEnded:game!.winner!==null||game!.draw})
}
const unitSpriteIndex:Record<string,number>={worker:0,infantry:1,archer:2,cavalry:3,cannon:4,transport:5,gunboat:6,fastboat:7,warship:8,destroyer:9,armoredship:10,aircraft:11,interceptor:12,bomber:13,'aa-vehicle':4}
const buildingSpriteCell:Record<string,[number,number]>={hq:[0,0],barracks:[1,0],range:[2,0],stable:[3,0],forge:[0,1],dock:[1,1],airfield:[2,1],house:[3,1],farm:[0,2],outpost:[1,2],tower:[2,2],windfarm:[3,2]}
const unitSheetUrls:Record<Faction,string>={jianguo:new URL('../assets/nanhai-units-atlas-jianguo-v1.webp',import.meta.url).href,guoyu:new URL('../assets/nanhai-units-atlas-guoyu-v1.webp',import.meta.url).href,shiyou:new URL('../assets/nanhai-units-atlas-shiyou-v1.webp',import.meta.url).href}
const modernUnitSheetUrls:Record<Faction,string>={jianguo:new URL('../assets/nanhai-units-atlas-jianguo-modern-v1.webp',import.meta.url).href,guoyu:new URL('../assets/nanhai-units-atlas-guoyu-modern-v1.webp',import.meta.url).href,shiyou:new URL('../assets/nanhai-units-atlas-shiyou-modern-v1.webp',import.meta.url).href}
const seaAirUnitSheetUrl=new URL('../assets/nanhai-sea-air-topdown-v2.webp',import.meta.url).href
const earlySeaUnitSheetUrl=new URL('../assets/nanhai-sea-early-topdown-v2.webp',import.meta.url).href
function unitSpriteArt(type:string,faction:Faction,era:number){
  if(era<2&&type in EARLY_SEA_ATLAS_CELLS)return {url:earlySeaUnitSheetUrl,index:EARLY_SEA_ATLAS_CELLS[type as keyof typeof EARLY_SEA_ATLAS_CELLS]!}
  if(type in SEA_AIR_ATLAS_CELLS)return {url:seaAirUnitSheetUrl,index:SEA_AIR_ATLAS_CELLS[type as keyof typeof SEA_AIR_ATLAS_CELLS]!}
  const index=unitSpriteIndex[type]??0,sheet=era>=2?modernUnitSheetUrls[faction]:unitSheetUrls[faction]
  return {url:sheet,index}
}
const buildingSheetUrl=new URL('../assets/nanhai-building-atlas-v3.webp',import.meta.url).href
const churchImageUrl=new URL('../assets/nanhai-church-v1.webp',import.meta.url).href
const windfarmImageUrl=new URL('../assets/nanhai-windfarm-v1.webp',import.meta.url).href
const plantationImageUrl=ACTIVE_GAME_ART_URL_BY_FILE['nanhai-plantation-v1.webp']
const buildingEraSheetUrls=[buildingSheetUrl,new URL('../assets/nanhai-building-atlas-industrial-v1.webp',import.meta.url).href,new URL('../assets/nanhai-building-atlas-modern-v1.webp',import.meta.url).href,new URL('../assets/nanhai-building-atlas-renewable-v1.webp',import.meta.url).href,new URL('../assets/nanhai-building-atlas-nuclear-v1.webp',import.meta.url).href]
const eraHouseSheetUrls=[undefined,new URL(`../assets/${ERA_HOUSE_ART[1]}`,import.meta.url).href,new URL(`../assets/${ERA_HOUSE_ART[2]}`,import.meta.url).href,new URL(`../assets/${ERA_HOUSE_ART[3]}`,import.meta.url).href]
const aaVehicleSheetUrls:Record<Faction,string>={jianguo:new URL('../assets/nanhai-aa-jianguo-v1.webp',import.meta.url).href,guoyu:new URL('../assets/nanhai-aa-guoyu-v1.webp',import.meta.url).href,shiyou:new URL('../assets/nanhai-aa-shiyou-v1.webp',import.meta.url).href}
const resourceSheetUrl=new URL('../assets/nanhai-resource-atlas-v1.webp',import.meta.url).href
const mineImageUrl=new URL('../assets/nanhai-mine-v1.webp',import.meta.url).href
const quarryImageUrl=new URL('../assets/nanhai-quarry-v1.webp',import.meta.url).href
const shelterImageUrl=new URL('../assets/nanhai-shelter-v1.webp',import.meta.url).href
const mechYardImageUrl=new URL('../assets/nanhai-mech-yard-v1.webp',import.meta.url).href
const nuclearPlantImageUrl=new URL('../assets/nanhai-nuclear-plant-v1.webp',import.meta.url).href
const giantMechImageUrl=new URL('../assets/nanhai-giant-mech-animations-v5.webp',import.meta.url).href
const b2ImageUrl=new URL('../assets/nanhai-b2-animations-v1.webp',import.meta.url).href
const carrierImageUrl=new URL(`../assets/${AIRCRAFT_CARRIER_ART}`,import.meta.url).href
function icon(type:string){
  if(type==='plantation')return `<span class="command-art building-art" role="img" aria-label="植樹場插畫" style="background-image:url('${plantationImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='nuclear-plant')return `<span class="command-art building-art" role="img" aria-label="核電廠插畫" style="background-image:url('${nuclearPlantImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='mech-yard')return `<span class="command-art building-art" role="img" aria-label="機甲工坊插畫" style="background-image:url('${mechYardImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='giant-mech')return `<span class="command-art unit-art" role="img" aria-label="巨神兵插畫" style="background-image:url('${giantMechImageUrl}');background-size:400% 400%;background-position:0% 0%"></span>`
  if(type==='carrier')return `<span class="command-art unit-art" role="img" aria-label="航空母艦插畫" style="background-image:url('${carrierImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='b2')return `<span class="command-art unit-art" role="img" aria-label="B-2 核轟炸機插畫" style="background-image:url('${b2ImageUrl}');background-size:400% 400%;background-position:0% 0%"></span>`
  if(type==='shelter')return `<span class="command-art building-art" role="img" aria-label="防空洞插畫" style="background-image:url('${shelterImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='mine'||type==='quarry'){const artUrl=type==='quarry'?quarryImageUrl:mineImageUrl;return `<span class="command-art building-art" role="img" aria-label="${type==='mine'?'礦坑':'石礦'}插畫" style="background-image:url('${artUrl}');background-size:contain;background-position:center"></span>`}
  if(type==='church')return `<span class="command-art building-art" role="img" aria-label="教堂插畫" style="background-image:url('${churchImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='windfarm'&&(game?.era[playerTeam]??0)===0)return `<span class="command-art building-art" role="img" aria-label="風力發電站插畫" style="background-image:url('${windfarmImageUrl}');background-size:contain;background-position:center"></span>`
  if(type==='aa-vehicle'){const faction=game?.factions[playerTeam]??chosen;return `<span class="command-art unit-art" style="background-image:url('${aaVehicleSheetUrls[faction]}');background-size:contain;background-position:center"></span>`}
  if(type in unitSpriteIndex||type in SEA_AIR_ATLAS_CELLS){const faction=game?.factions[playerTeam]??chosen,art=unitSpriteArt(type,faction,game?.era[playerTeam]??0),x=-(art.index%4)*35,y=-Math.floor(art.index/4)*35;return `<span class="command-art unit-art" style="background-image:url('${art.url}');background-position:${x}px ${y}px"></span>`}
  const typeCell=type in buildingSpriteCell?buildingSpriteCell[type]:type==='market'?[1,1]:type==='research'?[0,1]:[0,0],column=typeCell[0],row=typeCell[1]
  return `<span class="command-art building-art" style="background-image:url('${buildingSheetUrl}');background-position:${-column*35}px ${-row*35}px"></span>`
}
function resourceArt(resource:Resource){
  const index=(Object.keys(RESOURCE_NAMES) as Resource[]).indexOf(resource)
  return `<span class="resource-art" role="img" aria-label="${RESOURCE_NAMES[resource]}" style="background-image:url('${resourceSheetUrl}');background-size:500% 100%;background-position:${index*25}% center"></span>`
}

const nicknameInput=document.getElementById('player-nickname') as HTMLInputElement
const options=document.getElementById('faction-options')!
nicknameInput.value=localStorage.getItem('nanhai-player-nickname')??''
function playerNickname(){const value=nicknameInput.value.trim().replace(/[<>]/g,'').slice(0,16);return value||'玩家'}
// 25 項：開局稱呼與是否公開邀戰在同一流程完成。稱呼是公開邀請
// 顯示名稱的唯一來源，房號分享區的舊邀請暱稱欄只作鏡像顯示；
// 選擇會記在本機，下次開局沿用。公開邀戰勾選時若稱呼不可辨識，
// 摘要行直接說明缺什麼，不在畫面顯示工程術語或載入進度。
const openPublicInviteCheckbox=document.getElementById('open-public-invite') as HTMLInputElement
const openingChoiceSummary=document.getElementById('opening-choice-summary')!
let wantsPublicInvite=false
try{wantsPublicInvite=localStorage.getItem('nanhai-open-public-invite')==='1'}catch{}
openPublicInviteCheckbox.checked=wantsPublicInvite
function refreshOpeningChoice(){
  const validated=validateOpeningChoice({nickname:nicknameInput.value,wantsPublicInvite:openPublicInviteCheckbox.checked})
  const nuclearRuleEnabled=(document.getElementById('nuclear-era-enabled') as HTMLInputElement|null)?.checked===true
  wantsPublicInvite=openPublicInviteCheckbox.checked
  advancedSummary.textContent=`多人／進階設定 · AI ${(document.getElementById('ai-difficulty') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'容易'} · ${(document.getElementById('team-mode') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'自由混戰'} · 核能時代：${nuclearRuleEnabled?'開啟':'關閉'}`
  try{localStorage.setItem('nanhai-open-public-invite',wantsPublicInvite?'1':'0')}catch{}
  const inviteNicknameInput=document.getElementById('invite-nickname') as HTMLInputElement|null
  if(inviteNicknameInput)inviteNicknameInput.value=normalizeOpeningNickname(nicknameInput.value)
  openingChoiceSummary.textContent=`${validated.ok?openingChoiceCopy(validated.choice):validated.message} · 核能時代：${nuclearRuleEnabled?'開啟':'關閉'}`
}
nicknameInput.addEventListener('input',()=>{nicknameInput.value=nicknameInput.value.slice(0,16);localStorage.setItem('nanhai-player-nickname',nicknameInput.value.trim());refreshOpeningChoice()})
openPublicInviteCheckbox.addEventListener('change',()=>{refreshOpeningChoice()})
refreshOpeningChoice()
const sharedRoomCode=new URLSearchParams(location.hash.replace(/^#/,'')).get('join')
if(sharedRoomCode){advancedSettings.open=true;const validated=validateRoomCode(sharedRoomCode);if(validated.ok){(document.getElementById('room-code') as HTMLInputElement).value=validated.code;document.getElementById('join-room-panel')!.classList.remove('hidden');status(`已填入房間 ${validated.code}；確認後按「加入房間」連線。`)}else{document.getElementById('join-room-panel')!.classList.remove('hidden');status(validated.message)}}
const factionPortraitSheet=new URL('../assets/nanhai-faction-portraits-v3.webp',import.meta.url).href
for(const [id,f] of Object.entries(FACTIONS) as Array<[Faction,typeof FACTIONS[Faction]]>){const b=document.createElement('button');b.className=`faction-choice ${id}`;b.dataset.faction=id;b.innerHTML=`<span class="faction-portrait" style="--faction:${f.color}"><img class="portrait-sheet ${id}" src="${factionPortraitSheet}" alt="${f.name}角色插畫" fetchpriority="high"></span><span><strong>${f.name}</strong><small>${f.slogan}</small></span><span class="choice-check">✓</span>`;options.append(b)}
options.querySelector<HTMLButtonElement>('[data-faction=jianguo]')!.classList.add('active')
artPreload=prepareGameArt()
function selectFaction(id:Faction){chosen=id;options.querySelectorAll<HTMLButtonElement>('button').forEach(v=>v.classList.toggle('active',v.dataset.faction===id));if(!started)void artPreload.then(async ready=>{if(ready&&await waitForOpeningArt()&&!started&&chosen===id)await ensureImmediateFactionArt([id])});if(online&&!started){localReady=false;if(network.authoritative||network.role==='guest')network.send({type:'hello',protocolVersion:GAME_PROTOCOL_VERSION,faction:chosen,nickname:network.seatNickname||playerNickname()});else if(network.role==='host')broadcastPeerLobby();renderLobbyControls()}}
Array.from(options.querySelectorAll<HTMLButtonElement>('button')).forEach(button=>button.addEventListener('click',()=>selectFaction(button.dataset.faction as Faction)))
document.getElementById('match-size')!.addEventListener('change',e=>{matchSize=Number((e.target as HTMLSelectElement).value)})
document.getElementById('ai-difficulty')!.addEventListener('change',e=>{aiDifficulty=(e.target as HTMLSelectElement).value as typeof aiDifficulty})
const nuclearEraToggle=document.getElementById('nuclear-era-enabled') as HTMLInputElement
nuclearEraToggle.addEventListener('change',()=>{if(online&&network.role==='guest'){nuclearEraToggle.checked=nuclearEraEnabled;updateNuclearEraHelp(nuclearEraEnabled);refreshOpeningChoice();return}nuclearEraEnabled=nuclearEraToggle.checked;updateNuclearEraHelp(nuclearEraEnabled);refreshOpeningChoice();if(online&&!started){localReady=false;if(network.authoritative)network.send({type:'room-rules',nuclearEraEnabled});else if(network.role==='host'){peerReady.forEach((_,peer)=>peerReady.set(peer,false));broadcastPeerLobby()}}renderLobbyControls()})
const teamModeSelect=document.getElementById('team-mode') as HTMLSelectElement
teamModeSelect.append(new Option('4v4 聯盟','4v4'))
teamModeSelect.append(new Option('3v3 聯盟','3v3'))
const roomSizeSelect=document.createElement('select')
roomSizeSelect.id='room-size'
for(const count of [2,4,6,8] as const)roomSizeSelect.add(new Option(`${count} 席`,String(count)))
const roomSizeLabel=document.createElement('label')
roomSizeLabel.append('真人房間席位',roomSizeSelect)
document.querySelector('.network-panel')!.prepend(roomSizeLabel)
roomSizeSelect.addEventListener('change',()=>{roomCapacity=Number(roomSizeSelect.value) as 2|4|6|8})
teamModeSelect.addEventListener('change',()=>{
  teamMode=teamModeSelect.value as 'ffa'|'2v2'|'3v3'|'4v4'
  if(teamMode==='2v2'||teamMode==='3v3'||teamMode==='4v4'){
    roomCapacity=teamMode==='2v2'?4:teamMode==='3v3'?6:8
    roomSizeSelect.value=String(roomCapacity)
    roomSizeSelect.disabled=true
  }else{
    roomCapacity=Number(roomSizeSelect.value) as 2|4|6|8
    roomSizeSelect.disabled=false
  }
})
document.getElementById('map-choice')!.addEventListener('change',e=>{const select=e.target as HTMLSelectElement;chosenMap=select.value as MapId;mapSummary.textContent=`地圖：${select.selectedOptions[0]?.textContent??'海峽'}`})

async function receiveStartCheckpoint(checkpoint:GameCheckpoint,message:string,gateId?:string,nextRoundId=roundId){if(checkpoint?.version!==GAME_PROTOCOL_VERSION){pendingStart=null;network.close();const reason='房間遊戲版本不相容；請房主與所有玩家重新整理後再建立或加入房間。';status(reason);toast(reason);return}const count=checkpoint?.state?.factions?.length;if(!Number.isInteger(count)||nextRoundId<roundId)return;const pending={checkpoint,message,gateId,roundId:nextRoundId};pendingStart=pending;if(!artLoaded)artLoading.classList.remove('hidden');if(!await waitForOpeningArt())return;if(pendingStart!==pending)return;if(!artLoaded||!network.role||network.role==='host'&&!network.authoritative)return;const checkpointFactions=checkpoint.state.factions as Faction[],checkpointHasAntiAir=checkpoint.state.units.some(unit=>unit.type==="aa-vehicle");if(!await ensureImmediateFactionArt(checkpointFactions,checkpointHasAntiAir)||pendingStart!==pending)return;if(nextRoundId>roundId)clearPendingRoundActions();clearRematch();roundId=nextRoundId;snapshotGuard.reset();updateJoinRequest('',false);online=true;playerTeam=network.team as Team;beginMatch(count!,[]);const restored=Boolean(game?.restoreCheckpoint(checkpoint));if(restored){pendingStart=null;authorityCheckpoint=checkpoint;lastHostSnapshot=performance.now();lastGuestSnapshotHashReportAt=-Infinity;if(gateId){battleGateId=gateId;if(document.visibilityState!=='hidden')network.send({type:'battle-ready',gateId,roundId})}else clearBattleGate();updateHud();reportGuestSnapshotHash(true);submitGuestPublicMatchAttestation();status(gateId?'戰場已備妥，等待全軍就緒後開戰。':message)}}
function resumePendingArtGatedMatch(){if(waitingForArtGatedMatch||!pendingArtGatedMatch)return;waitingForArtGatedMatch=true;void (async()=>{try{if(!await waitForOpeningArt())return;const pending=pendingArtGatedMatch;if(!pending)return;const matchFactions=[...new Set<Faction>([chosen,'jianguo'])];if(!await ensureImmediateFactionArt(matchFactions))return;if(pendingArtGatedMatch!==pending)return;pendingArtGatedMatch=null;beginMatch(pending.count,pending.aiTeams)}finally{waitingForArtGatedMatch=false}})()}
function beginMatch(count:number,aiTeams:Team[]){hostSignalLost=false;document.getElementById('battle-wait')!.removeAttribute('disabled');resetPeerSnapshotSendFailureNotices();publicInviteConversationPending=false;publicInviteConversationActive=false;clearCeasefireProposal();
  // v1.813（A-22）：真正開戰時結束房主端的加入前洽談（AI 等候戰局不算開戰，洽談繼續）。
  if(!matchmakingAiGame&&preJoinState.phase==='active'&&preJoinState.role==='host'&&preJoinState.visitorId){network.endPreJoinChat(preJoinState.visitorId,'房主已開始戰局，洽談已結束。');endPreJoinLocal('room-started','房主已開始戰局，洽談已結束。');hidePreJoinPanel()}
  if(!preJoinPanel.classList.contains('hidden'))placePreJoinPanel()
  document.querySelector<HTMLElement>('#chat-panel .chat-heading')!.textContent='房間文字聊天';nuclearResultReadyAt=0;nuclearFinaleFocused=false;activeIslandWoodImport=0;checkpointImportToken++;replaySeekToken++;nuclearStrikePending=false;globalNuclearAlertUntil=0;lastP2PGlobalAlertAt=0;p2pGlobalAlertWasActive=false;clearBattleMessages();if(!artLoaded){pendingArtGatedMatch={count,aiTeams:[...aiTeams]};artLoading.classList.remove('hidden');resumePendingArtGatedMatch();return}pendingArtGatedMatch=null;const activeFactions=[...new Set<Faction>([chosen,'jianguo',...peerFactions.values()])];if(activeFactions.some(faction=>!loadedImmediateFactionArtUrls.has(IMMEDIATE_FACTION_UNIT_ART_URLS[faction][0]))){artLoading.classList.remove('hidden');void ensureImmediateFactionArt(activeFactions).then(ready=>{if(ready)beginMatch(count,aiTeams)});return}clearControlGroups();if(online&&!network.authoritative&&!matchmakingAiGame)holdBattleStart();else clearBattleGate();replayMode=false;replayPlaying=false;replayFinishNotified=false;authorityCheckpoint=null;const alliances=Array.from({length:count},(_,team)=>online&&teamMode==='2v2'&&count===4?(team===0||team===3?0:1):online&&teamMode==='3v3'&&count===6?(team<3?0:1):online&&teamMode==='4v4'&&count===8?(team<4?0:1):team);// 24 項：開戰時快照整場公開戰績的同意狀態（以席位為鍵）；只在 P2P 房主局有用，
// 權威局本來就不送公開戰績，單人局沒有其他真人。
if(online&&!network.authoritative&&network.role==='host')matchRecordConsent={hostTeam:playerTeam,host:hostPublicConsent,guests:new Map([...hostHumans].map(([peerId,seat])=>[seat,peerPublicConsent.get(peerId)??false] as [Team,boolean]))}
game=new RTSGame(chosen,'jianguo',aiTeams.length>0,count,aiTeams,alliances,chosenMap,(!online||matchmakingAiGame)&&aiTeams.length?aiDifficulty:'standard',nuclearEraEnabled);game.setPlayerName(playerTeam,playerNickname());canvas.dataset.playerName=game.playerNames[playerTeam];canvas.setAttribute('aria-label',`${game.playerNames[playerTeam]}的南海爭霸戰場`);for(const [peerId,seat] of hostHumans){game.setPlayerName(seat,peerNicknames.get(peerId)??`玩家 ${seat+1}`);const faction=peerFactions.get(peerId);if(faction)game.setFaction(seat,faction)}pendingBackgroundArtStart?.(game.factions,nuclearEraEnabled);if(online&&!network.authoritative&&network.role==='host')game.enableReplayRecording();started=true;frameRecoveryPaused=false;consecutiveFrameFailures=0;scheduleMapHelpCollapse();multiplayerReplayButton.classList.toggle('hidden',!(online&&(network.authoritative||network.role==='host'||network.role==='guest')));document.getElementById('game-root')!.append(chatDock);chatDock.classList.remove('in-lobby');chatDock.classList.add('in-match');paused=false;buildMode=null;wallLineStart=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;readyButton.classList.add('hidden');startOnlineButton.classList.add('hidden');const home=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq');renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);document.getElementById('intro')!.classList.add('hidden');document.getElementById('result')!.classList.add('hidden');document.getElementById('pause')!.classList.add('hidden');document.getElementById('top-hud')!.classList.remove('hidden');document.getElementById('bottom-hud')!.classList.remove('hidden');const matchmakingToggle=document.getElementById('matchmaking-toggle')!;matchmakingToggle.classList.toggle('hidden',online&&!matchmakingAiGame||tutorialActive||replayMode);updateMatchmakingButton();updateChatHudClearance();document.querySelector('.checkpoint-actions')!.classList.toggle('hidden',online);unlockAudio().catch(()=>toast('背景音樂無法播放，請檢查音訊檔或瀏覽器設定'));toast(tutorialActive?'練習戰場已開始；完成右側步驟即可熟悉基本操作。':`戰場：${MAPS[game.mapId].name}。工人採集後須運回主城或前哨；摧毀對手主城取得勝利！`);updateHud()}
function start(){pendingStart=null;clearRematch();roundId=0;snapshotGuard.reset();clearConnectionState();originalHumanSeats.clear();hostPublicConsent=false;peerPublicConsent.clear();matchRecordConsent=null;network.close();matchmakingAiGame=false;pendingChallengePeer=null;(document.getElementById('share-city') as HTMLInputElement).disabled=false;hostHumans.clear();peerProtocolVersions.clear();peerFactions.clear();peerNicknames.clear();peerReady.clear();peerConversation.clear();lobbyPlayers=[];roomReady=false;online=false;started=false;playerTeam=0;document.getElementById('start-online')!.classList.add('hidden');document.getElementById('ready-online')!.classList.add('hidden');beginMatch(matchSize,Array.from({length:matchSize-1},(_,i)=>i+1) as Team[])}
function returnToMainMenu(){
  resetPeerSnapshotSendFailureNotices()
  checkpointImportToken++;replaySeekToken++
  pendingStart=null
  if(online&&network.role==='host'&&started&&!network.authoritative)network.send({type:'host-left',roundId})
  clearRematch();roundId=0;snapshotGuard.reset();clearConnectionState();originalHumanSeats.clear();hostPublicConsent=false;peerPublicConsent.clear();matchRecordConsent=null
  clearControlGroups();clearBattleGate()
  joinSequence++;publicInviteConversationPending=false;publicInviteConversationActive=false;updateJoinRequest('',false)
  network.close();matchmakingAiGame=false;pendingChallengePeer=null;(document.getElementById('share-city') as HTMLInputElement).disabled=false;chatDock.classList.add('hidden');chatDock.classList.remove('open','in-match');resetChatRoom();for(const timer of pendingActionTimers.values())clearTimeout(timer);pendingActionTimers.clear();pendingActionLabels.clear();game=null;frameRecoveryPaused=false;consecutiveFrameFailures=0;authorityCheckpoint=null;peerCheckpoints.clear();peerSnapshotCounts.clear();peerSnapshotHashHistory.clear();peerSnapshotHashReportAt.clear();peerResyncPending.clear();hostHumans.clear();peerProtocolVersions.clear();peerFactions.clear();peerNicknames.clear();peerReady.clear();peerConversation.clear();lobbyPlayers=[];lobbyLatencies.clear();roomReady=false;localReady=false;online=false;started=false;paused=false;replayMode=false;replayPlaying=true;replayFinishNotified=false;tutorialActive=false;buildMode=null;wallLineStart=null;patrolCommandPending=false;guardCommandPending=false;demolishCommandPending=false;nuclearStrikePending=false;lastTouchTap=null;touchGesture=null;pinchState=null;dragging=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;syncCommandModeUi()
  closeTutorial();document.getElementById('pause')!.classList.add('hidden');document.getElementById('result')!.classList.add('hidden');airRaidAlertActive=false;document.getElementById('air-raid-banner')!.classList.add('hidden');document.getElementById('ceasefire-banner')!.classList.add('hidden');clearCeasefireProposal();document.getElementById('intro')!.classList.remove('hidden');document.getElementById('top-hud')!.classList.add('hidden');document.getElementById('bottom-hud')!.classList.add('hidden')
  for(const id of ['room-share','ready-online','start-online','reconnect','room-roster'])document.getElementById(id)!.classList.add('hidden')
  document.getElementById('download-multiplayer-replay')?.classList.add('hidden');finishP2PReplayTransfer()
  document.getElementById('join-room-panel')!.classList.add('hidden');(document.getElementById('room-code') as HTMLInputElement).value='';document.getElementById('room-share-code')!.textContent='';document.querySelector('.checkpoint-actions')!.classList.remove('hidden')
  status('已返回主畫面；可開始單人戰局，或建立／加入真人房間。')
  updateLobbyStage()
}
function status(message:string){const el=document.getElementById('network-status');if(el){const notice=network.turnConnectionNotice;el.textContent=notice&&!message.includes(notice)?`${message} · ${notice}`:message}}
function connectionErrorCopy(error:unknown){const detail=error instanceof Error?error.message:String(error);console.warn('[multiplayer-connection]',error);if(/訊號服務連線逾時|洽談連線逾時/.test(detail))return'訊號服務回應逾時，請檢查網路後重試。';if(/沒有提供有效的房間席位憑證|回傳了無效席位/.test(detail))return'房間席位資訊不完整，請重新加入；若仍失敗，請請房主重新建立房間。';if(/TURN.*(?:503|未設定|not configured)/i.test(detail))return'目前沒有可用的 TURN 中繼；若直連受限，請改用其他網路後重試。';return detail.replace(/^Error:\s*/,'')}
// 22 項：建房／加入流程的階段列與邀請可見性，文案由 src/v2/lobby.ts 集中產生。
// 23 項的斷線文案不在這裡，斷線時仍走 setConnectionState()／RECONNECT_STATE_COPY。
function updateLobbyStage(){const stage=document.getElementById('lobby-stage');if(!stage)return;const published=(document.getElementById('publish-invite') as HTMLButtonElement|null)?.dataset.published==='true';const connected=lobbyPlayers.filter(player=>player.connected);const ready=connected.filter(player=>player.ready);const input:LobbySummaryInput={started,online,roomReady,joining:joinAttemptPending,role:network.role,code:network.code,seat:online?playerTeam:null,capacity:network.capacity,connected:connected.length,ready:ready.length,published,inConversation:publicInviteConversationActive,notReadyNames:connected.filter(player=>!player.ready).map(player=>player.nickname??`玩家 ${player.team+1}`)};stage.textContent=formatLobbyStage(input);const visibility=document.getElementById('invite-visibility');if(visibility)visibility.textContent=inviteVisibilityCopy(published)}
// 第 82 輪：上方操作按鈕資訊正確化（只改 main.ts，不新增按鈕）。
// 公開邀請按鈕原本只有「公開邀請／取消公開邀請」文字，沒有停留／
// 朗讀說明：看不出房間代碼、是否已上架、有人應邀時取消會請離對方，
// 也沒寫明應戰是結束目前 AI 戰局重新開始公平 1 對 1、不是加入目前
// 戰局；邀請尚未確認上架時按鈕還寫「公開邀請」，點下去其實是取消
// 等待房間。以下依實際狀態寫明。
function updateMatchmakingButton(){
  const button=document.getElementById('matchmaking-toggle') as HTMLButtonElement|null
  if(!button)return
  const published=(document.getElementById('publish-invite') as HTMLButtonElement|null)?.dataset.published==='true'
  const creating=button.disabled&&Boolean(button.textContent?.includes('正在建立邀請'))
  const waiting=matchmakingAiGame||network.role==='host'&&roomReady
  const code=network.code?`房間代碼 ${network.code}；`:''
  let label:string
  if(creating)label='上方操作按鈕資訊：正在建立公開邀請，請稍候；建立完成後會顯示房間代碼。有人加入時會先詢問你是否結束目前 AI 戰局、重新開始公平 1 對 1，不會直接加入目前戰局。'
  else if(waiting&&published)label=`上方操作按鈕資訊：公開邀請已上架，${code}目前${pendingChallengePeer?'已有一位玩家應邀，正在等你決定是否應戰':hostHumans.size?`已有 ${hostHumans.size} 位玩家在等待房間`:'還沒有玩家應邀'}。點按取消公開邀請並關閉等待房間${pendingChallengePeer||hostHumans.size?'，等待中的玩家會被請離':''}；目前 AI 戰局會繼續。有人應戰時會先詢問你是否結束 AI 戰局、重新開始公平 1 對 1。`
  else if(waiting)label=`上方操作按鈕資訊：等待房間已建立，${code}但公開邀請尚未確認上架；點按會取消等待房間，目前 AI 戰局會繼續。想重新公開邀請，請取消後再點一次「公開邀請」。`
  else if(replayMode)label='上方操作按鈕資訊：重播中不能建立公開邀請；回到主畫面開始單人 AI 戰局後，才能在戰局中建立。'
  else if(tutorialActive)label='上方操作按鈕資訊：教學中不能建立公開邀請；結束教學並開始單人 AI 戰局後，才能在戰局中建立。'
  else if(online)label='上方操作按鈕資訊：目前是真人多人戰局，不能再建立公開邀請；這顆按鈕不會邀請新玩家加入目前戰局。'
  else if(started&&game)label='上方操作按鈕資訊：點按建立 1 對 1 公開邀請，並繼續目前 AI 戰局；有人應戰時會先詢問你是否結束目前 AI 戰局、重新開始公平 1 對 1，不會直接加入目前戰局。之後也可取消公開邀請，AI 戰局會繼續。'
  else label='上方操作按鈕資訊：開始單人 AI 戰局後，可在戰局中建立公開邀請；有人應戰時會先詢問你是否重新開始公平 1 對 1。'
  const text=creating?'正在建立邀請…':waiting?'取消公開邀請':'公開邀請'
  if(button.textContent!==text)button.textContent=text
  button.setAttribute('aria-pressed',String(published&&waiting))
  button.setAttribute('aria-busy',String(creating))
  button.title=label
  button.setAttribute('aria-label',label)
}
updateMatchmakingButton()
function showChallengePrompt(peerId:string){if(!matchmakingAiGame||!started||!game)return;if(pendingChallengePeer&&pendingChallengePeer!==peerId){network.kickPeer(peerId);return}if(pendingChallengePeer===peerId&&!document.getElementById('challenge-prompt')!.classList.contains('hidden')){network.send({type:'matchmaking-wait',nickname:playerNickname()},peerId);return}pendingChallengePeer=peerId;const name=peerNicknames.get(peerId)||`玩家 ${hostHumans.get(peerId)!+1}`;const factionName=FACTIONS[peerFactions.get(peerId)??'jianguo']?.name??'未選勢力';const elapsedMinutes=Math.floor(game.time/60),elapsedSeconds=Math.floor(game.time%60);const challengeCopy=`應邀挑戰資訊：${name}（${factionName}）已加入公開邀請房間${network.code?` ${network.code}`:''}，正在等待你決定；對方還沒加入目前這場 AI 戰局，也還沒佔正式對戰席位。目前 AI 戰局是${MAPS[game.mapId].name}、${ERAS[game.era[playerTeam]]}、已進行 ${elapsedMinutes} 分 ${elapsedSeconds} 秒，對話框開啟時不會暫停。按「結束 AI 戰局，開始真人對戰」會結束這場 AI 戰局（未儲存進度遺失）、鎖定房間並下架公開邀請，重新開始公平 1 對 1；按「繼續和 AI 玩」會繼續這場戰局、公開邀請保持開啟，但 ${name} 會被請離，想再應戰需重新從邀請加入。`;document.getElementById('challenge-copy')!.textContent=challengeCopy;const acceptButton=document.getElementById('accept-challenge') as HTMLButtonElement,declineButton=document.getElementById('decline-challenge') as HTMLButtonElement;acceptButton.title=`應戰 ${name}（${factionName}）：結束目前 AI 戰局（${MAPS[game.mapId].name}、已進行 ${elapsedMinutes} 分 ${elapsedSeconds} 秒，未儲存進度遺失），鎖定房間${network.code?` ${network.code}`:''}並下架公開邀請，重新開始公平 1 對 1 真人對戰；不是讓對方加入目前這場 AI 戰局`;acceptButton.setAttribute('aria-label',acceptButton.title);declineButton.title=`婉拒 ${name}：繼續目前 AI 戰局，公開邀請保持開啟，其他玩家仍可應戰；${name} 會被請離，想再應戰需重新從邀請加入`;declineButton.setAttribute('aria-label',declineButton.title);document.getElementById('challenge-prompt')!.classList.remove('hidden');network.send({type:'matchmaking-wait',nickname:playerNickname()},peerId);toast(`${name}（${factionName}）已應邀；AI 戰局不會暫停，請選擇是否結束 AI 戰局應戰。`)}
function declineChallenge(){const peerId=pendingChallengePeer;if(!peerId)return;pendingChallengePeer=null;document.getElementById('challenge-prompt')!.classList.add('hidden');network.kickPeer(peerId);status('已婉拒這位玩家並繼續 AI 戰局；公開邀請仍有效。');toast('繼續與 AI 對戰；公開邀請仍有效。')}
function acceptChallenge(){const peerId=pendingChallengePeer;if(!peerId||!hostHumans.has(peerId)){toast('應邀玩家已離開，請重新整理邀請清單再試一次。');document.getElementById('challenge-prompt')!.classList.add('hidden');pendingChallengePeer=null;return}const faction=peerFactions.get(peerId)??'jianguo',nickname=peerNicknames.get(peerId)??`玩家 ${hostHumans.get(peerId)!+1}`;pendingChallengePeer=null;document.getElementById('challenge-prompt')!.classList.add('hidden');network.lockRoom();(document.getElementById('publish-invite') as HTMLButtonElement).dataset.published='false';matchmakingAiGame=false;roomCapacity=2;teamMode='ffa';online=true;roundId=0;originalHumanSeats=new Set([0,...hostHumans.values()]);beginMatch(2,[]);const team=hostHumans.get(peerId)!;game!.setFaction(team,faction);game!.setPlayerName(team,nickname);const sent=sendPeerCheckpoint(peerId,'start',true);status(sent?`已接受 ${nickname} 的挑戰；公平新戰局已建立，等待各軍就緒。`:'真人戰局已建立，但初始同步失敗，請檢查連線。');toast(sent?`已接受應戰：${nickname}，全軍就緒後開始公平 1 對 1！`:'初始戰局同步失敗，請稍後重新連線。');updateMatchmakingButton()}
async function startAiWhileWaiting(){if(!roomReady||network.role!=='host'||(document.getElementById('publish-invite') as HTMLButtonElement).dataset.published!=='true'){toast('請先建立房間並公開邀請，再開始 AI 戰局。');return}if(hostHumans.size){toast('已有玩家加入房間；請先開始真人戰局或請對方離開。');return}matchmakingAiGame=true;online=true;localReady=false;beginMatch(matchSize,Array.from({length:matchSize-1},(_,index)=>index+1) as Team[]);const button=document.getElementById('matchmaking-toggle') as HTMLButtonElement;button.classList.remove('hidden');updateMatchmakingButton();toast('AI 戰局已開始；公開邀請仍在等待，玩家加入時會通知你。')}
function stopMatchmaking(){resetPeerSnapshotSendFailureNotices();if(pendingChallengePeer)network.kickPeer(pendingChallengePeer);pendingChallengePeer=null;document.getElementById('challenge-prompt')!.classList.add('hidden');if((document.getElementById('publish-invite') as HTMLButtonElement).dataset.published==='true')network.unpublishInvite();network.close();hostPublicConsent=false;peerPublicConsent.clear();matchRecordConsent=null;hostHumans.clear();peerProtocolVersions.clear();peerFactions.clear();peerNicknames.clear();peerReady.clear();peerConversation.clear();roomReady=false;online=false;matchmakingAiGame=false;if(game&&started)game.setAiTeams(Array.from({length:game.playerNames.length-1},(_,index)=>index+1) as Team[]);const publishButton=document.getElementById('publish-invite') as HTMLButtonElement;publishButton.dataset.published='false';publishButton.textContent='公開邀請';updateMatchmakingButton();void refreshPublicInvites();toast('已取消公開邀請；AI 戰局繼續進行。')}
async function toggleMatchmaking(){if(matchmakingAiGame||network.role==='host'&&roomReady){stopMatchmaking();return}if(!started||!game||online||replayMode||tutorialActive){toast('請先開始單人 AI 戰局，再建立公開邀請。');return}
  // v1.815（盤點 A-24）：戰局中公開邀請與開局前同一驗證——先驗證再建房，
  // 稱呼不可辨識時不建房、不上架，沿用開局稱呼規則（舊邀請暱稱欄只作
  // 沿用來源，不代入「玩家」或「匿名房主」）。
  const validated=validateMidMatchInvite({nickname:nicknameInput.value,legacyInviteNickname:(document.getElementById('invite-nickname') as HTMLInputElement).value})
  if(!validated.ok){status(validated.message);toast(validated.message);refreshOpeningChoice();return}
  const toggle=document.getElementById('matchmaking-toggle') as HTMLButtonElement;toggle.disabled=true;toggle.textContent='正在建立邀請…';updateMatchmakingButton();try{hostLeaderEpoch=0;pendingHandoff=null;handoffCandidatePeerId='';lastHandoffCheckpointAt=0;await network.create(2,(document.getElementById('share-city') as HTMLInputElement).checked);roomCapacity=2;roomReady=true;online=true;matchmakingAiGame=true;toggle.classList.remove('hidden');network.publishInvite(validated.displayName);status(`公開邀請正在上架；房間代碼 ${network.code}。有人加入時會詢問你是否開始真人對戰。`);toast(`正在公開邀請，房間代碼 ${network.code}`)}catch(error){online=false;roomReady=false;matchmakingAiGame=false;toggle.textContent='公開邀請';const copy=connectionErrorCopy(error);status(copy);toast(`公開邀請建立失敗：${copy}`)}finally{toggle.disabled=false;updateMatchmakingButton()}}
let inviteRefreshPending=false
let inviteRefreshRequested=false
let historyRefreshPending=false
let lastInviteListSignature:string|null=null
// 第 68 輪：公開邀請與風雲錄資訊正確化。邀請清單原本依伺服器
// 順序排列、剩餘分鐘在清單未變時不會更新（簽名相同直接返回），
// 快失效的邀請看不出來；風雲錄地圖顯示英文代碼（strait 等）、
// 沒寫對局長度與人數。本輪只改顯示文字與排序，不新增按鈕。
function inviteDetailText(code:string,available:number,expiresAt:number){
  const ms=expiresAt-Date.now(),minutes=Math.max(1,Math.ceil(ms/60000))
  const soon=ms<=5*60000?'（即將失效，想應戰請盡快）':''
  return `房間碼 ${code} · 尚餘 ${available} 席 · 邀請約 ${minutes} 分鐘後失效${soon}；可先聊天再決定應戰`
}
function refreshInviteExpiryTexts(list:HTMLElement){
  for(const detail of Array.from(list.querySelectorAll<HTMLElement>('[data-invite-expires]'))){
    detail.textContent=inviteDetailText(detail.dataset.inviteCode??'',Number(detail.dataset.inviteAvailable??0),Number(detail.dataset.inviteExpires??0))
  }
}
function publicMatchMapName(map:string){return (MAPS as Record<string,{name:string}>)[map]?.name??map}
function publicMatchRelativeTime(playedAt:number){
  const diff=Date.now()-playedAt
  if(!Number.isFinite(diff)||diff<0)return '剛剛'
  const minutes=Math.floor(diff/60000)
  if(minutes<1)return '剛剛'
  if(minutes<60)return `${minutes} 分鐘前`
  const hours=Math.floor(minutes/60)
  if(hours<24)return `${hours} 小時前`
  const days=Math.floor(hours/24)
  if(days===1)return '昨天'
  if(days<30)return `${days} 天前`
  return `${Math.floor(days/30)} 個月前`
}
function publicMatchDurationText(durationSeconds:number|null){
  if(durationSeconds===null||!Number.isFinite(durationSeconds)||durationSeconds<=0)return ''
  const total=Math.round(durationSeconds),minutes=Math.floor(total/60),seconds=total%60
  return minutes?`對局約 ${minutes} 分 ${seconds} 秒`:`對局約 ${seconds} 秒`
}
async function refreshPublicInvites(){const list=document.getElementById('public-invite-list');if(!list)return;if(inviteRefreshPending){inviteRefreshRequested=true;return}inviteRefreshPending=true;const refreshButton=document.getElementById('refresh-invites') as HTMLButtonElement|null;if(refreshButton){refreshButton.disabled=true;refreshButton.textContent='更新中…'}list.setAttribute('aria-busy','true');if(!list.childElementCount){const loading=document.createElement('div');loading.className='public-invite-empty';loading.textContent='正在集結可應戰的軍團…';list.append(loading)}try{const invites=(await network.publicInvites()).slice().sort((a,b)=>a.expiresAt-b.expiresAt),signature=JSON.stringify(invites),hasInvites=invites.length>0;document.getElementById('public-invites')?.classList.toggle('has-invites',hasInvites);document.getElementById('matchmaking-toggle')?.classList.toggle('has-invites',hasInvites);const inviteHeading=document.querySelector('.public-invite-heading strong');if(inviteHeading)inviteHeading.textContent=hasInvites?`或從公開邀請加入（目前 ${invites.length} 場，快失效的排前面）`:'或從公開邀請加入';if(signature===lastInviteListSignature){refreshInviteExpiryTexts(list);return}lastInviteListSignature=signature;list.replaceChildren();if(!invites.length){const empty=document.createElement('div');empty.className='public-invite-empty';empty.textContent='目前沒有公開中的邀請';list.append(empty);return}for(const invite of invites){const card=document.createElement('div');card.className='public-invite-card';card.setAttribute('role','listitem');const title=document.createElement('strong');title.textContent=`${invite.nickname} · ${invite.players}/${invite.capacity} 人`;const detail=document.createElement('small');detail.dataset.inviteExpires=String(invite.expiresAt);detail.dataset.inviteCode=invite.code;detail.dataset.inviteAvailable=String(invite.available);detail.textContent=inviteDetailText(invite.code,invite.available,invite.expiresAt);const join=document.createElement('button');join.className='gold-button';join.dataset.publicJoin=invite.code;join.disabled=joinAttemptPending;join.textContent=joinAttemptPending?'已有挑戰等待回應':'進房聊聊';join.title=`與 ${invite.nickname} 先聊天再決定是否應戰（房間碼 ${invite.code}，尚餘 ${invite.available} 席）`;join.setAttribute('aria-label',join.title);card.title=detail.textContent;card.setAttribute('aria-label',`${invite.nickname} 的公開邀請，${invite.players}/${invite.capacity} 人，${detail.textContent}`);join.addEventListener('click',()=>{if(joinAttemptPending)return;void openPreJoinChat(invite)});card.append(title,detail,join);list.append(card)}}catch(error){document.getElementById('public-invites')?.classList.remove('has-invites');document.getElementById('matchmaking-toggle')?.classList.remove('has-invites');if(!list.querySelector('.public-invite-card')){list.replaceChildren();const empty=document.createElement('div');empty.className='public-invite-empty';empty.textContent='公開邀請清單暫時無法載入；可稍後重新整理。';list.append(empty)}console.warn('Public invite listing unavailable',error)}finally{inviteRefreshPending=false;list.removeAttribute('aria-busy');const refreshButton=document.getElementById('refresh-invites') as HTMLButtonElement|null;if(refreshButton){refreshButton.disabled=false;refreshButton.textContent='重新整理'}if(inviteRefreshRequested){inviteRefreshRequested=false;void refreshPublicInvites()}}}
async function refreshPublicHistory(){const list=document.getElementById('public-match-list');if(!list||historyRefreshPending)return;historyRefreshPending=true;list.setAttribute('aria-busy','true');const empty=document.createElement('div');empty.className='public-invite-empty';empty.textContent='正在翻閱南海風雲錄…';if(!list.querySelector('.public-match-card')){list.replaceChildren();list.append(empty)}try{const matches=await network.publicMatches();list.replaceChildren();if(!matches.length){empty.textContent='目前還沒有公開邀請戰績';list.append(empty);return}for(const match of matches){const card=document.createElement('div');card.className='public-invite-card public-match-card';card.setAttribute('role','listitem');const time=new Date(match.playedAt).toLocaleString('zh-TW',{dateStyle:'short',timeStyle:'short'});const title=document.createElement('strong');const durationText=publicMatchDurationText(match.durationSeconds);title.textContent=`${publicMatchRelativeTime(match.playedAt)} · ${publicMatchMapName(match.map)}地圖 · ${match.players.length} 方${durationText?` · ${durationText}`:''}`;card.title=`${time} · ${publicMatchMapName(match.map)}地圖${durationText?` · ${durationText}`:''}`;const players=document.createElement('small');players.textContent=match.players.map(player=>`${player.name}${player.city?`（${player.city.country} · ${player.city.city}）`:'（所在地未公開）'}`).join('、');const result=document.createElement('small');result.className='public-match-result';result.textContent=match.draw?'結果：戰平（雙方主城同時失守或平手收場）':`勝方：${match.winner??'勝方'} · 擊敗 ${match.defeated?.join('、')||'對手'}`;card.setAttribute('aria-label',`${title.textContent}。${players.textContent}。${result.textContent}`);card.append(title,players,result);list.append(card)}}catch(error){if(!list.querySelector('.public-match-card')){list.replaceChildren();empty.textContent='南海風雲錄暫時無法載入；可稍後重新整理。';list.append(empty)}console.warn('Public match history unavailable',error)}finally{historyRefreshPending=false;list.removeAttribute('aria-busy')}}
function sendPeerCheckpoint(peerId:string,type:'start'|'snapshot'='snapshot',forceFull=false){
  if(!game)return false
  if(peerProtocolVersions.get(peerId)!==GAME_PROTOCOL_VERSION)return false
  const team=hostHumans.get(peerId)
  if(team===undefined)return false
  const checkpoint=game.checkpointFor(team),previous=peerCheckpoints.get(peerId),count=peerSnapshotCounts.get(peerId)??0,scheduledFull=forceFull||peerResyncPending.has(peerId)||!previous||count%40===39,transfer=checkpointTransfer(previous,checkpoint,scheduledFull)
  if(!transfer)return true
  const full=transfer.kind==='full',sent=full?network.send({type,state:checkpoint,roundId,...(type==='start'&&battleHolding?{gateId:battleGateId}:{})},peerId):network.send({type:'snapshot-delta',delta:transfer.delta,roundId},peerId)
  if(!sent){
    if(type==='snapshot'&&started&&!battleHolding)queuePeerSnapshotSendFailureNotice(peerId,team)
    return false
  }
  resolvePeerSnapshotSendFailureNotice(peerId)
  peerCheckpoints.set(peerId,checkpoint);rememberPeerSnapshotHash(peerId,checkpoint);peerSnapshotCounts.set(peerId,full?0:count+1);if(full)peerResyncPending.delete(peerId)
  return true
}
if(import.meta.env.DEV){const debug=(window as Window&{__gameDebug?:Record<string,unknown>}).__gameDebug;if(debug){debug.teamUnitCount=(team:number)=>game?.units.filter(unit=>unit.team===team).length??0;debug.sendLargeCheckpointFixture=(peerId:string,count:number)=>{if(!game||!started||!Number.isInteger(count)||count<1||count>4000)return null;const team=hostHumans.get(peerId);if(team===undefined)return null;const internals=game as unknown as {id:number;units:UnitState[]},template=internals.units.find(unit=>unit.team===team&&unit.type==='worker'&&unit.hp>0);if(!template)return null;for(let index=0;index<count;index++){const unit=structuredClone(template);unit.id=internals.id++;unit.x=WORLD.width-40;unit.y=WORLD.height-40;unit.hp=0;unit.target=null;unit.targetId=null;unit.harvestId=null;unit.carrying=0;unit.carryResource=null;unit.embarkedOn=null;unit.boardTargetId=null;delete unit.buildingId;delete unit.shelteredIn;internals.units.push(unit)}const checkpoint=game.checkpointFor(team),checkpointChars=JSON.stringify(checkpoint).length,sent=sendPeerCheckpoint(peerId,'snapshot',true);return{sent,checkpointChars,count:internals.units.filter(unit=>unit.team===team).length}}}}
function sendHandoffCheckpoint(now:number,reason:'periodic'|'guest-action'='periodic'){
  if(!game||!started||battleHolding||online===false||network.authoritative||network.role!=='host')return
  const seats=[...hostHumans].map(([peerId,team]):HandoffSeat=>({team,peerId,connected:true,human:true})),current=seats.find(seat=>seat.peerId===handoffCandidatePeerId)
  let candidate=current??chooseHandoffSuccessor(seats,playerTeam)
  if(handoffCandidatePeerId&&handoffCandidateTimedOut(handoffCandidateStartedAt,now)&&(!handoffOutstanding||handoffCandidateTimedOut(handoffOutstanding.sentAt,now))){candidate=nextHandoffSuccessor(seats,playerTeam,handoffCandidatePeerId);handoffTrace('candidate-timeout-rotated',{roundId:handoffOutstanding?.roundId??roundId,tick:handoffOutstanding?.tick??game.tick,leaderEpoch:handoffOutstanding?.leaderEpoch??hostLeaderEpoch,hash:handoffOutstanding?.hash,details:{from:handoffCandidatePeerId,to:candidate?.peerId??null,ageMs:now-handoffCandidateStartedAt,checkpointSent:Boolean(handoffOutstanding)}});handoffOutstanding=null;handoffCandidateStartedAt=now}
  if(current&&current.peerId!==candidate?.peerId)handoffOutstanding=null
  if(candidate?.peerId!==handoffCandidatePeerId){handoffCandidatePeerId=candidate?.peerId??'';handoffCandidateStartedAt=candidate?now:0;handoffOutstanding=null}
  if(handoffOutstanding&&handoffOutstanding.peerId===handoffCandidatePeerId){if(now-handoffOutstanding.sentAt<2500){if(reason==='guest-action')handoffRefreshPending=true;return}handoffOutstanding=null}
  if(!candidate){handoffTrace('checkpoint-skipped-no-successor',{roundId,tick:game.tick,leaderEpoch:hostLeaderEpoch,details:{connectedGuests:hostHumans.size}});return}
  const checkpoint=game.checkpoint(),actionDedup=guestActionDedup.snapshot()
  const roster=[...hostHumans].map(([peerId,team])=>({peerId,team,faction:peerFactions.get(peerId)??'jianguo' as Faction,nickname:peerNicknames.get(peerId)??`玩家 ${team+1}`}))
  const announced=network.announceHandoffPosition(roundId,checkpoint.state.tick,hostLeaderEpoch,candidate.peerId,checkpoint.hash)
  const sent=network.send({type:'host-handoff-checkpoint',checkpoint,roundId,leaderEpoch:hostLeaderEpoch,hostTeam:playerTeam,roster,actionDedup,matchRecordConsent:matchRecordConsent?{hostTeam:matchRecordConsent.hostTeam,host:matchRecordConsent.host,guests:[...matchRecordConsent.guests]}:null},candidate.peerId)
  handoffTrace('checkpoint-sent',{roundId,tick:checkpoint.state.tick,leaderEpoch:hostLeaderEpoch,hash:checkpoint.hash,details:{positionAnnounced:announced,checkpointSent:sent,guestCount:roster.length,reason,dedupEntries:actionDedup.entries.length}})
  lastHandoffCheckpointAt=now
  if(sent&&announced){handoffRefreshPending=false;handoffOutstanding={peerId:candidate.peerId,roundId,tick:checkpoint.state.tick,leaderEpoch:hostLeaderEpoch,hash:checkpoint.hash,sentAt:now}}
}
// 第 75 輪：再戰提議資訊正確化（只改 main.ts，不新增按鈕）
// 原本等待進度只有「已同意幾分之幾」數字，看不出誰已同意、
// 還在等誰，也不寫提議約 30 秒無人回覆會自動取消；已同意的
// 訪客收不到後續進度更新；提議進行中「再戰一局」按鈕文字與
// 說明不變，訪客重按也沒有任何回饋；同意／婉拒按鈕沒有停留
// 說明。本輪把這些資訊寫清楚，全部本機顯示文字，不改再戰
// 規則、平衡與同步格式（不新增封包欄位）。
function syncAgainButton(){const button=document.getElementById('again') as HTMLButtonElement|null;if(!button)return;if(online&&network.role==='host'&&rematchProposal){button.textContent='撤回再戰提議';button.title='撤回目前的再戰提議，全員仍留在原房間，可重新提議'}else if(online&&network.role==='guest'&&pendingGuestRematchId.startsWith('accepted:')){button.textContent='已同意再戰';button.title='你已同意再戰，等待其他真人席位確認；全員同意才開新局，約 30 秒無人回覆提議自動取消'}else if(online&&network.role==='guest'&&pendingGuestRematchId&&!pendingGuestRematchId.startsWith('proposal:')){button.textContent='再戰提議等待回覆';button.title='再戰提議已送給房主，等待房主回覆；你仍留在原房間'}else{button.textContent='再戰一局';button.title=online?'向原房間戰友提議再戰一局，須全員同意才開新局，約 30 秒無人回覆提議自動取消、可重新提議；有人離線時不會改由 AI 代打':'用目前主畫面設定（地圖、勢力、AI 難度）直接再開一局單人戰局'}button.setAttribute('aria-label',button.title)}
function setRematchCopy(message:string,actions=false){document.getElementById('rematch-copy')!.textContent=message;const accept=document.getElementById('rematch-accept') as HTMLButtonElement,decline=document.getElementById('rematch-decline') as HTMLButtonElement;accept.classList.toggle('hidden',!actions);decline.classList.toggle('hidden',!actions);accept.title='同意與原班人馬在原房間再戰一局；仍須所有真人席位都同意才開新局，約 30 秒無人回覆提議自動取消';accept.setAttribute('aria-label',accept.title);decline.title='婉拒這次再戰提議，提議立即取消；全員仍留在原房間，可重新提議';decline.setAttribute('aria-label',decline.title);rematchPrompt.classList.toggle('hidden',!actions)}
function clearRematch(){if(rematchProposal)window.clearTimeout(rematchProposal.timer);rematchProposal=null;pendingRematchRequest=null;pendingGuestRematchId='';rematchPrompt.classList.add('hidden');syncAgainButton()}
function rematchAvailable(){return Boolean(online&&started&&game&&!network.authoritative&&!matchmakingAiGame&&(game.winner!==null||game.draw))}
function startNextRound(){if(!game||network.role!=='host')return;const count=game.factions.length,map=game.mapId,required=new Set<Team>([playerTeam,...hostHumans.values()]);if(originalHumanSeats.size&&[...originalHumanSeats].some(team=>!required.has(team))){clearRematch();status('原真人席位有人離線；本房暫停再戰，請原玩家先重新加入或離開房間。');toast('原真人席位尚未全員歸隊，沒有改由 AI 代打。');return}const aiTeams=Array.from({length:count},(_,i)=>i as Team).filter(team=>!required.has(team));clearPendingRoundActions();clearRematch();clearCeasefireProposal();roundId++;handoffOutstanding=null;handoffCandidatePeerId='';snapshotGuard.reset();chosenMap=map;peerCheckpoints.clear();peerSnapshotCounts.clear();peerSnapshotHashHistory.clear();peerSnapshotHashReportAt.clear();peerResyncPending.clear();peerReady.clear();pendingStart=null;authorityCheckpoint=null;paused=false;matchmakingAiGame=false;const preservedRecordConsent=matchRecordConsent;beginMatch(count,aiTeams);if(preservedRecordConsent)matchRecordConsent=preservedRecordConsent;game!.setFaction(playerTeam,chosen);game!.setPlayerName(playerTeam,playerNickname());originalHumanSeats=new Set(required);for(const [peerId,team] of hostHumans){game!.setFaction(team,peerFactions.get(peerId)??'jianguo');game!.setPlayerName(team,peerNicknames.get(peerId)??`玩家 ${team+1}`);sendPeerCheckpoint(peerId,'start',true)}releaseReadyBattle();status('原班人馬已同意再戰，正在整備全新戰局。')}
function updateRematchProgress(){if(network.role!=='host'||!rematchProposal)return;const electorate=[...rematchProposal.electorate.values()].sort((a,b)=>a-b);const message=`等待再戰確認：${ceasefireVoteSummary([...rematchProposal.votes],electorate)}。全員同意才開新局，約 30 秒無人回覆提議自動取消，可重新提議。`;document.getElementById('result-copy')!.textContent=message;syncAgainButton();for(const peerId of hostHumans.keys())network.send({type:'rematch-progress',proposalId:rematchProposal.id,roundId,votes:rematchProposal.votes.size,total:rematchProposal.electorate.size},peerId)}
function openHostRematchProposal(acceptedPeer?:string){if(!rematchAvailable()||network.role!=='host'||rematchProposal)return;const required=new Set([0,...hostHumans.values()]);if(originalHumanSeats.size&&[...originalHumanSeats].some(team=>!required.has(team))){clearRematch();document.getElementById('result-copy')!.textContent='原真人席位有人離線；請原玩家先重新加入，或選擇返回主畫面。空席不會自動改由 AI 參加再戰。';return}const electorate=new Map<string,Team>([['host',playerTeam],...hostHumans]);const votes=new Set<number>([playerTeam]);if(acceptedPeer){const team=hostHumans.get(acceptedPeer);if(team!==undefined)votes.add(team)}pendingRematchRequest=null;rematchPrompt.classList.add('hidden');const id=`${roundId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;const proposal:RematchProposal={id,votes,electorate,timer:0};rematchProposal=proposal;proposal.timer=window.setTimeout(()=>cancelHostRematch('再戰邀請逾時；仍可留在結算畫面重新邀請。'),30_000);for(const peerId of hostHumans.keys())network.send({type:'rematch-proposal',proposalId:id,roundId,acceptedTeams:[...votes],total:electorate.size},peerId);updateRematchProgress();if(votes.size===electorate.size)startNextRound()}
function cancelHostRematch(message:string){if(!rematchProposal)return;const id=rematchProposal.id;for(const peerId of rematchProposal.electorate.keys())if(peerId!=='host')network.send({type:'rematch-cancel',proposalId:id,roundId,message},peerId);clearRematch();document.getElementById('result-copy')!.textContent=message;status(message)}
function requestRematch(){if(!rematchAvailable()){if(online&&network.authoritative)toast('此房型目前不支援原房再戰；請返回主畫面後重新建立房間。');return}if(network.role==='host'){if(rematchProposal){cancelHostRematch('已撤回再戰提議。');return}openHostRematchProposal();return}if(network.role==='guest'){if(pendingGuestRematchId){toast(pendingGuestRematchId.startsWith('accepted:')?'你已同意再戰，等待其他真人席位確認；全員同意才開新局。':pendingGuestRematchId.startsWith('proposal:')?'房主的再戰提議待你決定，請在提示中按「同意再戰」或「婉拒」。':'再戰提議已送給房主，等待房主回覆；你仍留在原房間。');return}const requestId=`${roundId}-${Date.now()}-${Math.random().toString(36).slice(2)}`;if(!network.send({type:'rematch-request',requestId,roundId})){toast('再戰提議沒有送出，請確認房間連線。');return}pendingGuestRematchId=requestId;document.getElementById('result-copy')!.textContent='再戰提議已送給房主，等待回覆；房主接受後仍須所有真人席位同意才開新局，你仍留在原房間。';syncAgainButton()}}
function acceptRematchPrompt(){if(network.role==='host'&&pendingRematchRequest){const peerId=pendingRematchRequest.peerId;openHostRematchProposal(peerId);return}if(network.role==='guest'&&pendingGuestRematchId.startsWith('proposal:')){const proposalId=pendingGuestRematchId.slice('proposal:'.length);if(!network.send({type:'rematch-vote',proposalId,roundId,yes:true})){toast('同意訊息沒有送出，請確認房間連線。');return}pendingGuestRematchId=`accepted:${proposalId}`;rematchPrompt.classList.add('hidden');document.getElementById('result-copy')!.textContent='已同意再戰，等待其他真人席位確認；全員同意才開新局，約 30 秒無人回覆提議自動取消，可重新提議。';syncAgainButton()}}
function declineRematchPrompt(){if(network.role==='host'&&pendingRematchRequest){const request=pendingRematchRequest;if(!network.send({type:'rematch-cancel',requestId:request.id,roundId,message:'房主婉拒再戰；戰局與房間仍保留。'},request.peerId)){toast('婉拒通知沒有送出；請確認房間連線後重試。');return}clearRematch();document.getElementById('result-copy')!.textContent='已婉拒再戰；仍可在結算畫面重新提議。';return}if(network.role==='guest'&&pendingGuestRematchId.startsWith('proposal:')){if(!network.send({type:'rematch-vote',proposalId:pendingGuestRematchId.slice('proposal:'.length),roundId,yes:false})){toast('婉拒訊息沒有送出；請確認房間連線後重試。');return}pendingGuestRematchId='';rematchPrompt.classList.add('hidden');document.getElementById('result-copy')!.textContent='已婉拒再戰，提議已取消；全員仍留在原房間，可重新提議。';syncAgainButton()}}
// ---- 26 項「多人一致停戰」：提議／投票／撤回／啟動（P2P 房主為權威端）----
function ceasefireAvailable(){return Boolean(online&&started&&game&&!replayMode&&!battleHolding&&game.winner===null&&!game.draw)}
function ceasefireElectorate():Team[]{return [playerTeam,...hostHumans.values()].sort((a,b)=>a-b) as Team[]}
function ceasefireProposalId(){return `${roundId}-${Date.now()}-${Math.random().toString(36).slice(2)}`}
// 第 71 輪：停戰提議資訊正確化（只改顯示文字，不新增按鈕）
// 原本停戰秒數一律寫原始秒數（300 秒看不出是 5 分鐘），提議
// 提示不寫提議者勢力、誰已同意／還在等誰，也不寫提議約 30 秒
// 無人回覆會自動取消；同意／婉拒與提議按鈕沒有停留說明。本輪
// 把這些資訊寫清楚，全部本機顯示，不改停戰規則與同步格式。
function formatCeasefireDuration(seconds:number){return seconds>=60&&seconds%60===0?`${seconds/60} 分鐘`:`${seconds} 秒`}
function ceasefireFactionSuffix(team:number){const faction=game?FACTIONS[game.factions[team]]?.name:undefined;return faction?`（${faction}）`:''}
function ceasefireTeamLabel(team:number){return `${game?.playerNames[team]??`玩家 ${team+1}`}${ceasefireFactionSuffix(team)}${team===playerTeam?' · 你':''}`}
function ceasefireVoteSummary(votes:number[],electorate:number[]){const agreed=electorate.filter(team=>votes.includes(team)),waiting=electorate.filter(team=>!votes.includes(team));return `已同意 ${agreed.length}/${electorate.length}${agreed.length?`（${agreed.map(ceasefireTeamLabel).join('、')}）`:''}${waiting.length?`；等待 ${waiting.map(ceasefireTeamLabel).join('、')}`:''}`}
function setCeasefireCopy(message:string,actions=false){document.getElementById('ceasefire-copy')!.textContent=message;const accept=document.getElementById('ceasefire-accept') as HTMLButtonElement,decline=document.getElementById('ceasefire-decline') as HTMLButtonElement;accept.classList.toggle('hidden',!actions);decline.classList.toggle('hidden',!actions);accept.title='同意這次停戰提議；仍須所有真人席位都同意才生效，期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天';accept.setAttribute('aria-label',accept.title);decline.title='婉拒這次停戰提議，提議立即取消，戰局照常進行';decline.setAttribute('aria-label',decline.title);ceasefirePrompt.classList.toggle('hidden',!actions)}
function clearCeasefireProposal(){if(ceasefireProposalTimer)window.clearTimeout(ceasefireProposalTimer);ceasefireProposalTimer=0;ceasefireProposal=null;pendingCeasefireRequest=null;pendingGuestCeasefireId='';ceasefireProgressMessage='';ceasefirePrompt.classList.add('hidden');updateCeasefireControls()}
let lastCeasefireBannerSeconds=-1
function updateCeasefireBanner(){const banner=document.getElementById('ceasefire-banner');if(!banner)return;if(!game||!game.isCeasefireActive()){if(lastCeasefireBannerSeconds!==-1){banner.classList.add('hidden');lastCeasefireBannerSeconds=-1}return}const state=game.ceasefireState()!,remaining=game.ceasefireRemainingSeconds();if(remaining!==lastCeasefireBannerSeconds){lastCeasefireBannerSeconds=remaining;banner.querySelector('span')!.textContent=ceasefireActiveCopy(state.durationSeconds,remaining);banner.title=`停戰剩餘約 ${formatCeasefireDuration(remaining)}（共 ${formatCeasefireDuration(state.durationSeconds)}），到時自動恢復交戰`;banner.setAttribute('aria-label',banner.title)}banner.classList.remove('hidden')}
function updateCeasefireControls(){const controls=document.getElementById('ceasefire-controls');if(!controls)return;if(game&&(game.winner!==null||game.draw)&&ceasefireProposal){clearCeasefireProposal();return}const available=ceasefireAvailable();controls.classList.toggle('hidden',!online);const button=document.getElementById('ceasefire-propose') as HTMLButtonElement|null;const statusEl=document.getElementById('ceasefire-status');if(!button||!statusEl)return;button.disabled=!available&&!ceasefireProposal&&!pendingGuestCeasefireId;const withdrawing=Boolean(ceasefireProposal&&ceasefireProposal.proposer===playerTeam||pendingGuestCeasefireId);button.textContent=withdrawing?'撤回停戰提議':'提議停戰';button.title=withdrawing?'撤回目前的停戰提議，戰局照常進行':`向所有真人席位提議停戰 ${formatCeasefireDuration(ceasefireDurationSeconds)}；須全員同意才生效，有人婉拒或約 30 秒無人回覆，提議自動取消`;button.setAttribute('aria-label',button.title);const durationSelect=document.getElementById('ceasefire-duration') as HTMLSelectElement|null;if(durationSelect){durationSelect.title=`停戰長度，目前選 ${formatCeasefireDuration(ceasefireDurationSeconds)}；提議送出後仍須全員同意才生效`;durationSelect.setAttribute('aria-label',durationSelect.title)}const active=game?.isCeasefireActive();statusEl.textContent=active?ceasefireActiveCopy(game!.ceasefireState()!.durationSeconds,game!.ceasefireRemainingSeconds()):ceasefireProposal?`停戰提議：${ceasefireTeamLabel(ceasefireProposal.proposer)} 提議停戰 ${formatCeasefireDuration(ceasefireProposal.durationSeconds)}；${ceasefireVoteSummary(ceasefireProposal.votes,ceasefireProposal.electorate)}。全員同意才生效，約 30 秒無人回覆自動取消。`:ceasefireProgressMessage||(available?'停戰須全員同意才生效；期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天。':'停戰只在多人戰局進行中可用。')}
function broadcastCeasefireProposal(){if(!ceasefireProposal)return;for(const peerId of hostHumans.keys())network.send({type:'ceasefire-proposal',proposalId:ceasefireProposal.id,roundId,proposer:ceasefireProposal.proposer,durationSeconds:ceasefireProposal.durationSeconds,votes:[...ceasefireProposal.votes],total:ceasefireProposal.electorate.length,electorate:[...ceasefireProposal.electorate]},peerId)}
function updateCeasefireProgress(){if(network.role!=='host'||!ceasefireProposal)return;ceasefireProgressMessage=`停戰提議：${ceasefireTeamLabel(ceasefireProposal.proposer)} 提議停戰 ${formatCeasefireDuration(ceasefireProposal.durationSeconds)}；${ceasefireVoteSummary(ceasefireProposal.votes,ceasefireProposal.electorate)}。全員同意才生效，約 30 秒無人回覆自動取消。`;for(const peerId of hostHumans.keys())network.send({type:'ceasefire-progress',proposalId:ceasefireProposal.id,roundId,votes:ceasefireProposal.votes.length,total:ceasefireProposal.electorate.length},peerId);updateCeasefireControls()}
function cancelHostCeasefire(message:string){if(!ceasefireProposal)return;const id=ceasefireProposal.id;for(const peerId of hostHumans.keys())network.send({type:'ceasefire-cancel',proposalId:id,roundId,message},peerId);clearCeasefireProposal();status(message);toast(message)}
function activateHostCeasefire(){if(!ceasefireProposal||!game)return;const proposal=ceasefireProposal;if(!game.startCeasefire(proposal.proposer,proposal.durationSeconds)){clearCeasefireProposal();return}const state=game.ceasefireState()!;for(const peerId of hostHumans.keys())network.send({type:'ceasefire-started',proposalId:proposal.id,roundId,proposer:proposal.proposer,durationSeconds:proposal.durationSeconds,startTick:state.startTick,endTick:state.endTick},peerId);clearCeasefireProposal();toast(ceasefireActiveCopy(proposal.durationSeconds,proposal.durationSeconds));updateCeasefireBanner()}
// 房主開案：房主即同意（房主是提議者，或已在提示中接受客端提議）。2 人局房主一點頭即全員一致，直接啟動。
function openHostCeasefireProposal(proposer:Team,durationSeconds:CeasefireDuration,electorate:Team[]):boolean{if(!ceasefireAvailable()||ceasefireProposal||game?.isCeasefireActive())return false;const made=createCeasefireProposal({id:ceasefireProposalId(),roundId,proposer,durationSeconds,electorate});if(!made.ok){toast(made.message);return false}ceasefireProposal=made.proposal;ceasefireProposalTimer=window.setTimeout(()=>cancelHostCeasefire('停戰提議逾時；戰局繼續。'),CEASEFIRE_PROPOSAL_TIMEOUT_MS);const result=voteCeasefire(ceasefireProposal,playerTeam,true);broadcastCeasefireProposal();if(result.status==='unanimous'){activateHostCeasefire();return true}updateCeasefireProgress();return true}
function withdrawCeasefire(){if(network.role==='host'&&ceasefireProposal){cancelHostCeasefire('已撤回停戰提議；戰局繼續。');return}if(!pendingGuestCeasefireId)return;const proposalId=pendingGuestCeasefireId.split(':').slice(1).join(':');if(network.authoritative){if(network.send({type:'ceasefire-withdraw',proposalId,roundId})){pendingGuestCeasefireId='';toast('已撤回停戰提議；戰局繼續。')}else toast('撤回訊息沒有送出，請確認連線。')}else if(network.send({type:'ceasefire-withdraw',proposalId,roundId})){pendingGuestCeasefireId='';ceasefirePrompt.classList.add('hidden');toast('已撤回停戰提議；戰局繼續。')}else toast('撤回訊息沒有送出，請確認房間連線。')}
function proposeCeasefire(){if(!ceasefireAvailable()){toast('停戰提議只在多人戰局進行中可用。');return}if(ceasefireProposal&&ceasefireProposal.proposer===playerTeam){withdrawCeasefire();return}if(pendingGuestCeasefireId){withdrawCeasefire();return}if(network.role==='host'&&pendingCeasefireRequest){toast('有其他玩家的停戰提議待你回覆，請先在提示中決定。');return}if(game?.isCeasefireActive()){toast('停戰進行中。');return}const durationSeconds=ceasefireDurationSeconds;if(network.authoritative){const id=ceasefireProposalId();if(!network.send({type:'ceasefire-propose',proposalId:id,roundId,durationSeconds})){toast('停戰提議沒有送出，請確認連線。');return}pendingGuestCeasefireId=`request:${id}`;toast(`停戰 ${formatCeasefireDuration(durationSeconds)} 提議已送出，等待其他玩家確認；全員同意才生效。`);updateCeasefireControls();return}if(network.role==='host'){openHostCeasefireProposal(playerTeam,durationSeconds,ceasefireElectorate());return}const id=ceasefireProposalId();if(!network.send({type:'ceasefire-propose',proposalId:id,roundId,durationSeconds})){toast('停戰提議沒有送出，請確認房間連線。');return}pendingGuestCeasefireId=`request:${id}`;toast(`停戰 ${formatCeasefireDuration(durationSeconds)} 提議已送給房主，等待回覆；全員同意才生效。`);updateCeasefireControls()}
function acceptCeasefirePrompt(){if(network.role==='host'&&pendingCeasefireRequest){const request=pendingCeasefireRequest;pendingCeasefireRequest=null;ceasefirePrompt.classList.add('hidden');openHostCeasefireProposal(request.team,request.durationSeconds,ceasefireElectorate());return}if(pendingGuestCeasefireId.startsWith('proposal:')){const proposalId=pendingGuestCeasefireId.slice('proposal:'.length);if(!network.send({type:'ceasefire-vote',proposalId,roundId,yes:true})){toast('同意訊息沒有送出，請確認房間連線。');return}pendingGuestCeasefireId=`accepted:${proposalId}`;ceasefirePrompt.classList.add('hidden');ceasefireProgressMessage='已同意停戰，等待其他玩家確認。';updateCeasefireControls()}}
function declineCeasefirePrompt(){if(network.role==='host'&&pendingCeasefireRequest){const request=pendingCeasefireRequest;if(!network.send({type:'ceasefire-cancel',proposalId:request.id,roundId,message:'房主婉拒停戰；戰局繼續。'},request.peerId)){toast('婉拒通知沒有送出；請確認房間連線後重試。');return}pendingCeasefireRequest=null;ceasefirePrompt.classList.add('hidden');toast('已婉拒停戰；戰局繼續。');return}if(pendingGuestCeasefireId.startsWith('proposal:')){const proposalId=pendingGuestCeasefireId.slice('proposal:'.length);if(!network.send({type:'ceasefire-vote',proposalId,roundId,yes:false})){toast('婉拒訊息沒有送出，請確認房間連線。');return}pendingGuestCeasefireId='';ceasefirePrompt.classList.add('hidden');toast('已婉拒停戰；戰局繼續。')}}
// 客端／權威客戶端共用的停戰封包處理（P2P 客端走 else-if 鏈，權威客戶端走專屬分支）。
function handleCeasefirePacket(p:Record<string,unknown>):boolean{
  if(p.type==='ceasefire-proposal'&&p.roundId===roundId&&typeof p.proposalId==='string'&&ceasefireAvailable()){
    const durationSeconds=normalizeCeasefireDuration(p.durationSeconds),proposer=Number(p.proposer) as Team
    const votes=Array.isArray(p.votes)?p.votes.filter((team):team is number=>Number.isInteger(team)):[];const total=Number(p.total)||2
    const electorate=Array.isArray(p.electorate)?p.electorate.filter((team):team is number=>Number.isInteger(team)):[]
    const voteText=electorate.length?ceasefireVoteSummary(votes,electorate):`已同意 ${votes.length}/${total}`
    if(proposer===playerTeam){pendingGuestCeasefireId=`accepted:${p.proposalId}`;ceasefirePrompt.classList.add('hidden');ceasefireProgressMessage=`你提議停戰 ${formatCeasefireDuration(durationSeconds)}；${voteText}。全員同意才生效，約 30 秒無人回覆自動取消。`;updateCeasefireControls()}
    else{pendingGuestCeasefireId=`proposal:${p.proposalId}`;setCeasefireCopy(`${ceasefireTeamLabel(proposer)} 提議停戰 ${formatCeasefireDuration(durationSeconds)}（${voteText}）。全員同意後才生效，約 30 秒無人回覆提議自動取消；期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天。`,true)}
    return true
  }
  if(p.type==='ceasefire-progress'&&p.roundId===roundId&&typeof p.proposalId==='string'){
    const votesDone=Number(p.votes)||0,votesTotal=Number(p.total)||2;ceasefireProgressMessage=`等待停戰確認 ${votesDone}/${votesTotal}${votesTotal>votesDone?`，還差 ${votesTotal-votesDone} 人同意`:''}；全員同意才生效，約 30 秒無人回覆自動取消。`;updateCeasefireControls();return true
  }
  if(p.type==='ceasefire-cancel'&&p.roundId===roundId&&typeof p.proposalId==='string'&&(pendingGuestCeasefireId===`proposal:${p.proposalId}`||pendingGuestCeasefireId===`accepted:${p.proposalId}`||pendingGuestCeasefireId===`request:${p.proposalId}`)){
    const message=String(p.message||'停戰提議已取消；戰局繼續。');clearCeasefireProposal();toast(message);return true
  }
  if(p.type==='ceasefire-started'&&p.roundId===roundId&&typeof p.proposalId==='string'){
    clearCeasefireProposal();const durationSeconds=normalizeCeasefireDuration(p.durationSeconds);toast(ceasefireActiveCopy(durationSeconds,durationSeconds));updateCeasefireBanner();return true
  }
  return false
}
const readyButton=document.getElementById('ready-online') as HTMLButtonElement
const startOnlineButton=document.getElementById('start-online') as HTMLButtonElement
{const createRoomInfo='建立真人房間：建立後會產生 6 碼房號，把房號、加入連結或 QR Code 傳給朋友；建立房間的一方負責模擬戰局，請保持頁面開啟。';const createRoomButton=document.getElementById('create-room') as HTMLButtonElement;createRoomButton.title=createRoomInfo;createRoomButton.setAttribute('aria-label',createRoomInfo);const joinOpenInfo='加入真人房間：輸入朋友分享的 6 碼房號或加入連結，加入後按「準備開戰」，全員準備後由房主開始。';const joinOpenButton=document.getElementById('join-room-open') as HTMLButtonElement;joinOpenButton.title=joinOpenInfo;joinOpenButton.setAttribute('aria-label',joinOpenInfo);const joinInfo='加入房間：用輸入的房號連線到朋友的房間；貼上整條加入連結也會自動取出房號。加入後按「準備開戰」。';const joinButton=document.getElementById('join-room') as HTMLButtonElement;joinButton.title=joinInfo;joinButton.setAttribute('aria-label',joinInfo);const cancelJoinInfo='返回：不加入房間，回到建立或加入的選擇；不會影響已建立的房間。';const cancelJoinButton=document.getElementById('cancel-join-room') as HTMLButtonElement;cancelJoinButton.title=cancelJoinInfo;cancelJoinButton.setAttribute('aria-label',cancelJoinInfo)}
const publicInvitePanel=document.getElementById('public-invites')
const siteViewCount=document.querySelector('.site-view-count')
if(publicInvitePanel&&siteViewCount)siteViewCount.after(publicInvitePanel)
function peerLobby():V2LobbyPlayer[]{return Array.from({length:network.capacity},(_,team)=>{const peer=[...hostHumans].find(([,seat])=>seat===team)?.[0];return{team,connected:team===0||peer!==undefined,ready:team===0?localReady:peerReady.get(peer??'')??false,faction:team===0?chosen:peerFactions.get(peer??'')??'jianguo',nickname:team===0?playerNickname():peerNicknames.get(peer??'')??`玩家 ${team+1}`,latency:lobbyLatencies.get(team)??null,inConversation:peer===undefined?false:peerConversation.get(peer)??false}})}
// 第 69 輪：房間席位名冊資訊正確化。空席原本顯示「玩家 N」與
// 預設勢力、延遲寫「測量中」，看起來像已有真人；自己與房主也
// 沒標示，延遲只有數字看不出好壞，踢出按了就生效沒有確認。
function renderRoomRoster(){
  roomRoster.replaceChildren()
  const seats=Array.from({length:network.capacity},(_,team)=>lobbyPlayers.find(player=>player.team===team)??{team,connected:false,ready:false,faction:'jianguo',latency:null})
  const connectedCount=seats.filter(player=>player.connected).length
  const readyCount=seats.filter(player=>player.connected&&player.ready).length
  roomRoster.setAttribute('aria-label',`房間席位狀態：共 ${seats.length} 席，真人 ${connectedCount} 人，${readyCount} 人已準備，空席 ${seats.length-connectedCount} 席由 AI 接手`)
  for(const player of seats){
    const seat=document.createElement('div');seat.className=`lobby-seat${player.connected?' connected':''}${player.ready?' ready':''}`;seat.dataset.seat=String(player.team+1);seat.setAttribute('role','listitem')
    const mode=teamMode as V2LobbyMode
    const side=mode==='2v2'?(player.team===0||player.team===3?1:2):mode==='3v3'?(player.team<3?1:2):mode==='4v4'?(player.team<4?1:2):player.team+1
    const teamName=mode==='ffa'?`第 ${side} 隊`:`${side===1?'甲':'乙'}隊`
    const factionName=FACTIONS[player.faction as Faction]?.name??'未選勢力'
    const isSelf=player.connected&&player.team===playerTeam
    const marks=[player.team===0&&player.connected?'房主':'',isSelf?'你':''].filter(Boolean)
    const displayName=!player.connected?`空席 ${player.team+1}`:`${player.nickname??(player.team===0?'房主':'玩家 '+(player.team+1))}${marks.length?`（${marks.join(' · ')}）`:''}`
    const factionText=player.connected?factionName:`AI 接手 · ${factionName}`
    const readiness=!player.connected?'等待真人加入':player.inConversation?'洽談中 · 尚未接受應戰':player.ready?'已準備':'等待準備'
    const measuredLatency=lobbyLatencies.get(player.team)??player.latency
    const latency=!player.connected?'—':isSelf?'本機':typeof measuredLatency==='number'&&Number.isFinite(measuredLatency)?`${Math.round(measuredLatency)} ms · ${measuredLatency<=80?'順暢':measuredLatency<=180?'普通':'延遲偏高'}`:'測量中'
    const seatSummary=`席位 ${player.team+1}：${displayName}，${teamName}，${factionText}，${readiness}，延遲 ${latency}`
    seat.title=seatSummary;seat.setAttribute('aria-label',seatSummary)
    for(const value of [`${displayName} · ${teamName}`,factionText,readiness,latency]){const cell=document.createElement('span');cell.textContent=value;seat.append(cell)}
    if(network.role==='host'&&!network.authoritative&&!started&&player.connected&&player.team!==0){const kick=document.createElement('button');kick.type='button';kick.className='lobby-kick';kick.textContent='踢出';const kickName=player.nickname??`玩家 ${player.team+1}`;kick.title=`將${kickName}移出房間；踢出後此房間內無法再次加入`;kick.setAttribute('aria-label',`踢出${kickName}，踢出後此房間內無法再次加入`);kick.addEventListener('click',()=>{if(!window.confirm(`確定要將${kickName}移出房間嗎？踢出後此房間內無法再次加入。`))return;if(network.kickPeer(`p${player.team}`))toast(`已將${kickName}移出房間；此房間內無法再次加入`);else toast(`沒有成功移出${kickName}，請確認連線後再試一次`)});seat.append(kick)}
    roomRoster.append(seat)
  }
}

// 第 85 輪：房間準備／開戰／分享按鈕資訊正確化（只改 main.ts，不新增按鈕）。
// 原本「準備開戰」「開始多人戰局」只有文字，看不出按下後果、
// 還在等誰準備、空席由誰接手；「公開邀請」已公開變成「取消
// 公開邀請」後，停留說明仍寫公開前的內容；複製房號／連結與
// 「先玩 AI」也看不出目前房號與能不能按的原因。本輪把這些
// 狀態即時寫進停留／朗讀說明，全部本機顯示，不改房間、
// 邀請、平衡與同步格式。
function syncRoomActionInfo(){
  const active=lobbyPlayers.filter(player=>player.connected)
  const readyCount=active.filter(player=>player.ready).length
  const notReadyNames=active.filter(player=>!player.ready).map(player=>player.nickname??`玩家 ${player.team+1}`)
  const emptySeats=Math.max(0,network.capacity-active.length)
  const readyInfo=publicInviteConversationActive
    ?localReady
      ?`已接受邀請並準備：房主看到全員準備後才能開始公平 1 對 1；按下「取消準備」會回到洽談中，房主將不能開始。目前 ${readyCount}/${active.length} 人已準備${notReadyNames.length?`，還在等：${notReadyNames.join('、')}`:''}。`
      :`接受邀請並準備：按下表示接受應戰並準備開戰，不會直接加入房主目前的 AI 戰局，而是重新開始公平 1 對 1；取消準備會回到洽談中。目前 ${readyCount}/${active.length} 人已準備。`
    :localReady
      ?`取消準備：你已準備，目前 ${readyCount}/${active.length} 人已準備${notReadyNames.length?`，還在等：${notReadyNames.join('、')}`:'，全員已準備，等房主按「開始多人戰局」'}；按下取消後房主將不能開始。空席 ${emptySeats} 席由 AI 接手。`
      :`準備開戰：按下表示你已準備；所有已連線真人（${active.length} 人）都準備後，房主才能按「開始多人戰局」，空席 ${emptySeats} 席由 AI 接手。目前 ${readyCount}/${active.length} 人已準備${notReadyNames.length?`，尚未準備：${notReadyNames.join('、')}`:''}。`
  readyButton.title=readyInfo;readyButton.setAttribute('aria-label',readyInfo);readyButton.setAttribute('aria-pressed',String(localReady))
  const modeText=teamMode==='ffa'?'自由混戰':`${teamMode} 聯盟`
  const startInfo=active.length===0
    ?'開始多人戰局：目前還沒有已連線真人，先等朋友加入並按「準備開戰」。'
    :notReadyNames.length
      ?`開始多人戰局：還不能開始，${notReadyNames.join('、')}尚未按「準備開戰」（目前 ${readyCount}/${active.length} 人已準備）；全員準備後才能開始。地圖 ${MAPS[chosenMap].name} · ${modeText} · 核能時代規則${nuclearEraEnabled?'開啟':'關閉'} · 空席 ${emptySeats} 席由 AI 接手。`
      :`開始多人戰局：全員已準備（${readyCount}/${active.length} 人）。地圖 ${MAPS[chosenMap].name} · ${modeText} · 核能時代規則${nuclearEraEnabled?'開啟':'關閉'} · 空席 ${emptySeats} 席由 AI 接手；開始後房間鎖定，不能再加入新玩家。`
  startOnlineButton.title=startInfo;startOnlineButton.setAttribute('aria-label',startInfo)
  const publishButton=document.getElementById('publish-invite') as HTMLButtonElement|null
  if(publishButton){
    const published=publishButton.dataset.published==='true'
    const busy=publishButton.disabled&&publishButton.getAttribute('aria-busy')==='true'
    const publishInfo=busy
      ?published?'正在取消公開：等待邀請服務回覆，約 5 秒內沒有回覆會提示重新整理邀請清單再試。':'正在公開邀請：等待邀請服務回覆，約 5 秒內沒有回覆會提示重新整理邀請清單再試。'
      :published
        ?`取消公開邀請：目前已公開，房號 ${network.code} 與你的稱呼顯示在首頁公開邀請清單，約 30 分鐘後自動下架；取消後清單立刻下架，但房間不會關閉，拿到房號的朋友仍可加入。`
        :`公開邀請：公開後首頁公開邀請清單會顯示房號 ${network.code} 與你的稱呼，其他玩家可直接應戰，約 30 分鐘後自動下架；不公開時只有拿到房號的朋友能加入。`
    publishButton.title=publishInfo;publishButton.setAttribute('aria-label',publishInfo);publishButton.setAttribute('aria-pressed',String(published))
  }
  const copyCode=document.getElementById('copy-room-code') as HTMLButtonElement|null
  if(copyCode){const info=`複製房間代碼 ${network.code}：朋友在「加入真人房間」輸入這組 6 碼即可加入；請保持房間頁面開啟。`;copyCode.title=info;copyCode.setAttribute('aria-label',info)}
  const copyLink=document.getElementById('copy-room-link') as HTMLButtonElement|null
  if(copyLink){const info=`複製加入連結（房號 ${network.code}）：朋友開啟後會自動填入房號，確認後按「加入房間」才會連線。`;copyLink.title=info;copyLink.setAttribute('aria-label',info)}
  const shareLink=document.getElementById('share-room-link') as HTMLButtonElement|null
  if(shareLink){const info=`分享連結（房號 ${network.code}）：用系統分享把加入連結傳給朋友，朋友開啟後自動填入房號，確認後按「加入房間」。`;shareLink.title=info;shareLink.setAttribute('aria-label',info)}
  const playAi=document.getElementById('play-ai-while-waiting') as HTMLButtonElement|null
  if(playAi){
    const published=(document.getElementById('publish-invite') as HTMLButtonElement|null)?.dataset.published==='true'
    const info=!published
      ?'先玩 AI，邀請繼續等待：要先按「公開邀請」把邀請上架，才能先打 AI 戰局等人應戰。'
      :hostHumans.size
        ?`先玩 AI，邀請繼續等待：已有 ${hostHumans.size} 名玩家加入房間，不能先玩 AI；請先開始真人戰局，或請對方離開。`
        :'先玩 AI，邀請繼續等待：邀請已公開，可先打 AI 戰局；有人應戰時會通知你，接受後結束目前 AI 戰局，重新開始公平 1 對 1。'
    playAi.title=info;playAi.setAttribute('aria-label',info)
  }
  const shareCity=document.getElementById('share-city') as HTMLInputElement|null
  if(shareCity){
    const info=shareCity.disabled
      ?`同意在公開戰績顯示網路估算城市（不讀 GPS）：房間已建立，這一局的設定已送出，不能再改；目前${shareCity.checked?'已同意':'未同意'}。`
      :`同意在公開戰績顯示網路估算城市（不讀 GPS）：目前${shareCity.checked?'已勾選同意':'未勾選，不同意'}；建立房間前可取消勾選，匿名參賽的對局不留公開紀錄。`
    shareCity.title=info;shareCity.setAttribute('aria-label',info)
  }
}

function renderLobbyControls(){
  updateLobbyStage()
  syncRoomActionInfo()
  const lobbyActive=online&&!started&&roomReady
  const canShow=lobbyActive&&(network.role==='host'||network.connectedCount>0)
  const canPrepareWhileConnecting=lobbyActive&&!network.authoritative&&network.role==='guest'
  readyButton.classList.toggle('hidden',!canShow&&!canPrepareWhileConnecting)
  startOnlineButton.classList.toggle('hidden',!online||started||network.role!=='host'||!roomReady)
  roomRoster.classList.toggle('hidden',!canShow)
  nuclearEraToggle.disabled=online&&network.role==='guest'
  chatDock.classList.toggle('hidden',!online||!roomReady)
  chatDock.classList.toggle('in-match',started)
  chatDock.classList.toggle('in-lobby',lobbyActive&&!started)
  document.querySelector<HTMLElement>('#chat-panel .chat-heading')!.textContent=publicInviteConversationActive?'公開邀請洽談 · 先聊聊，再決定是否應戰':'房間文字聊天'
  if(lobbyActive)document.querySelector('.network-panel')?.append(chatDock)
  else if(started)document.getElementById('game-root')?.append(chatDock)
  if(!preJoinPanel.classList.contains('hidden'))placePreJoinPanel()
  if(!online||started)return
  readyButton.textContent=publicInviteConversationActive?(localReady?'已接受邀請 · 取消準備':'接受邀請並準備'):localReady?'取消準備':'準備開戰'
  if(!canShow){status(publicInviteConversationActive?'邀請洽談中：你尚未接受應戰；可先聊天，完成後按「接受邀請並準備」。':`已加入房間 ${network.code}，正在建立直連；可先按「準備開戰」`);return}
  const active=lobbyPlayers.filter(player=>player.connected)
  const ready=active.filter(player=>player.ready).length
  const host=network.role==='host'&&(network.authoritative?network.team===0:true)
  startOnlineButton.disabled=!host||active.length===0||ready!==active.length
  startOnlineButton.textContent=`開始多人戰局（已準備 ${ready}/${active.length}）`
  const connected=lobbyPlayers.filter(player=>player.connected).length
  renderRoomRoster()
  const notReadyNames=lobbyPlayers.filter(player=>player.connected&&!player.ready).map(player=>player.nickname??`玩家 ${player.team+1}`)
  const modeText=teamMode==='ffa'?'自由混戰':`${teamMode} 聯盟`
  const mapText=network.role==='host'?` · 地圖 ${MAPS[chosenMap].name}`:''
  const lobbyStatus=`房間代碼：${network.code}${mapText} · ${modeText} · 核能時代規則${nuclearEraEnabled?'開啟':'關閉'} · 真人 ${connected}/${network.capacity} · ${ready}/${connected} 人已準備${connected<network.capacity?' · 空席由 AI 接手':''}${publicInviteConversationActive&&!localReady?' · 邀請洽談中，尚未接受應戰':''}`
  status(ready<connected?`${lobbyStatus} · 尚未準備：${notReadyNames.join('、')}`:lobbyStatus)
  syncRoomActionInfo()
}
function broadcastPeerLobby(target?:string){
  if(network.authoritative||network.role!=='host'||started)return
  lobbyPlayers=peerLobby();renderLobbyControls()
  for(const peerId of hostHumans.keys())if(!target||target===peerId)network.send({type:'lobby',capacity:network.capacity,mode:teamMode,nuclearEraEnabled,players:lobbyPlayers},peerId)
}
function setLocalReady(){
  localReady=!localReady
  if(network.authoritative||network.role==='guest')network.send({type:'ready',ready:localReady})
  // v1.813（A-22）：接受邀請（按下準備）＝結束洽談狀態，取消準備＝回到洽談中。
  if(publicInviteConversationActive&&network.role==='guest')network.send({type:'conversation',active:!localReady})
  else if(network.role==='host')broadcastPeerLobby()
  if(network.role!=='host'){
    const player=lobbyPlayers.find(value=>value.team===network.team)
    if(player)player.ready=localReady
  }
  renderLobbyControls()
}
readyButton.addEventListener('click',setLocalReady)
async function launchOnline(){if(!artLoaded){artLoading.classList.remove('hidden');if(!await artPreload)return}
  if(started||!lobbyPlayers.some(player=>player.connected)||lobbyPlayers.some(player=>player.connected&&!player.ready)){toast('所有已連線玩家都要先按「準備開戰」');return}
  if(network.authoritative){network.send({type:'start',map:chosenMap,mode:teamMode,nuclearEraEnabled});status('已送出開戰指令，正在初始化權威戰局');return}
  const activeFactions=[...new Set<Faction>([chosen,'jianguo',...peerFactions.values()])]
  if(!await ensureImmediateFactionArt(activeFactions))return
  network.lockRoom()
  const aiTeams=Array.from({length:roomCapacity-1},(_,i)=>i+1).filter(team=>![...hostHumans.values()].includes(team as Team)) as Team[]
  roundId=0;originalHumanSeats=new Set([0,...hostHumans.values()])
  beginMatch(roomCapacity,aiTeams)
  hostHumans.forEach((team,peerId)=>{game!.setFaction(team,peerFactions.get(peerId)??chosen);sendPeerCheckpoint(peerId,'start',true)})
  releaseReadyBattle()
  status('各軍正在整備，全員就緒後才會開戰。')
}
startOnlineButton.addEventListener('click',launchOnline)
network.onLobby=(players,mode,nuclearRule)=>{lobbyPlayers=players;if(!document.getElementById('chat-panel')!.classList.contains('hidden'))refreshChatRecipients();if(mode)teamMode=mode;if(typeof nuclearRule==='boolean'){nuclearEraEnabled=nuclearRule;nuclearEraToggle.checked=nuclearRule;updateNuclearEraHelp(nuclearRule);refreshOpeningChoice()}if(network.authoritative){const own=players.find(player=>player.team===network.team);if(own)localReady=own.ready}renderLobbyControls()}
const tutorialSteps=[
  ['選取拓荒者',touchControls?'目標：選取一名拓荒者。點擊基地附近的拓荒者；本局敵軍不會主動攻擊。':'目標：選取一名拓荒者。在基地附近左鍵點擊拓荒者；本局敵軍不會主動攻擊。','目標完成：你已選取拓荒者。'],
  ['下達採集指令',touchControls?'目標：讓拓荒者採集食物或木材。保持選取並點擊附近資源，資源會運回主城。':'目標：讓拓荒者採集食物或木材。保持選取並右鍵點擊附近資源，資源會運回主城。','目標完成：拓荒者已接到採集命令。'],
  ['建造民居','目標：完成 1 間民居，提升人口上限後再訓練小隊。打開「建造」分頁，選擇民居，再點擊主城附近空地；工地會逐步成形，請等它完工。','目標完成：民居已完工，人口上限提高；現在可以訓練小隊。'],
  ['訓練第一支小隊','目標：先訓練 3 名步兵；等三名都出兵後，再派出第一支小隊。不要讓單兵先深入。','目標完成：3 名步兵已出兵；現在可集結小隊下達第一個攻擊命令。'],
  ['下達攻擊移動',touchControls?'目標：雙擊一名步兵全選畫面內步兵，按「指定攻擊移動」，再點擊畫面置中的敵方主城（練習目標）。正式對戰建議至少集結 3 名步兵再派出；攻擊移動會沿路接戰。':'目標：雙擊一名步兵全選畫面內步兵，按「指定攻擊移動」，再右鍵點擊畫面置中的敵方主城（練習目標）。正式對戰建議至少集結 3 名步兵再派出；攻擊移動會沿路接戰。','目標完成：至少 3 名步兵已接到攻擊移動命令。'],
  ['摧毀練習目標','目標：摧毀附近的練習主城，看到勝利畫面。正式對戰的勝利條件也是摧毀敵方聯盟主城。','目標完成：練習主城已摧毀！正式戰局中，先建立經濟與軍隊，再摧毀敵方聯盟主城。'],
  ['人口上限','看頂部「人口」數字。每棟完工民居提高 8 人上限；訓練佇列也會預留人口。快到上限時先補民居，避免部隊無法加入訓練。','已了解：民居要完工才增加上限，預留人口也會占用空間。'],
  ['升級時代','選取主城，打開「時代」分頁，查看下一時代的資源需求並開始升級。升級需要時間；新時代會解鎖後續建築、科技與兵種。','已了解：先備妥資源，再從主城「時代」分頁升級。'],
  ['兵種相剋',`相剋示範：步兵打騎兵為 ${COUNTERS.infantry.cavalry!.toFixed(2)} 倍傷害；弓箭手打步兵為 ${COUNTERS.archer.infantry!.toFixed(2)} 倍；騎兵打弓箭手為 ${COUNTERS.cavalry.archer!.toFixed(2)} 倍。火炮打建築為 ${COUNTERS.cannon.hq!.toFixed(2)} 倍。偵察敵軍後，按兵種搭配出兵。`,'已了解：依敵軍種類選兵，不要只堆同一種部隊。'],
  ['海運登島','運輸船最多載 4 名陸軍。選取陸軍後右鍵友方運輸船登船；再把船開到安全海岸附近下令卸載，登島後再派陸軍攻擊。','已了解：先登船、把船帶到海岸、卸載後再下達陸軍命令。'],
  ['防空與避難','敵機來襲時看空襲警報。防空砲車與截擊機能有效對付空軍；拓荒者可進入完工防空洞避難。看見核警報時，優先派截擊機攔截 B-2。正式對戰目標：摧毀敵方聯盟主城；接著可開始一場容易 AI 練習。','已了解：防空部隊負責攔截，拓荒者可進防空洞避難。']
]
function tutorialLessonReady(){return tutorialStepDone||tutorialIndex>=6&&tutorialIndex<=10}
// 第 72 輪：實戰教學資訊正確化（只改顯示文字，不新增按鈕）
// 原本進度只寫第幾步，看不出前六步要實作、後五步是參考說明，
// 「下一步」不能按也不寫原因，各按鈕沒有停留說明。本輪把這些
// 資訊寫清楚，全部本機顯示，不改教學判定與同步格式。
function renderTutorial(){const step=tutorialSteps[tutorialIndex],ready=tutorialLessonReady(),referenceLesson=tutorialIndex>=6&&tutorialIndex<=10,overlay=document.getElementById('tutorial-overlay')!;overlay.classList.toggle('tutorial-reference',referenceLesson);const remaining=tutorialSteps.length-tutorialIndex-1;document.getElementById('tutorial-progress')!.textContent=`實戰教學 ${tutorialIndex+1} / ${tutorialSteps.length} · ${referenceLesson?'參考說明，讀完即可下一步':'實作練習，完成目標才能下一步'}${remaining?` · 之後還有 ${remaining} 步`:' · 最後一步'}${ready&&!referenceLesson?' · 已完成':''}`;document.getElementById('tutorial-title')!.textContent=step[0];document.getElementById('tutorial-copy')!.textContent=referenceLesson?`${step[1]}\n重點：${step[2].replace(/^已了解：/,'')}`:ready?step[2]:step[1];const back=document.getElementById('tutorial-back') as HTMLButtonElement;back.disabled=tutorialIndex===0;back.title=tutorialIndex===0?'已經是第一步，沒有上一步':`回到上一步「${tutorialSteps[tutorialIndex-1][0]}」重新練習；回到該步後要重新完成目標才能再下一步`;back.setAttribute('aria-label',back.title);const next=document.getElementById('tutorial-next') as HTMLButtonElement;next.disabled=!ready;next.textContent=tutorialIndex===tutorialSteps.length-1?'完成教學':'下一步';next.title=!ready?`先完成這一步的目標「${step[0]}」，完成後才能下一步`:tutorialIndex===tutorialSteps.length-1?'完成教學並關閉教學面板，留在目前戰場':`前往下一步「${tutorialSteps[tutorialIndex+1][0]}」`;next.setAttribute('aria-label',next.title);const easy=document.getElementById('tutorial-easy-practice') as HTMLButtonElement;easy.classList.toggle('hidden',tutorialIndex!==tutorialSteps.length-1);easy.title='結束教學，立刻開始一場 1v1 容易 AI 練習戰局';easy.setAttribute('aria-label',easy.title);const close=document.getElementById('tutorial-close') as HTMLButtonElement;close.title='結束教學並關閉教學面板，留在目前練習戰場；之後可從主畫面重新開始實戰教學';close.setAttribute('aria-label',close.title);const attackMove=document.getElementById('tutorial-attack-move') as HTMLButtonElement;attackMove.classList.toggle('hidden',tutorialIndex!==4||ready);attackMove.disabled=ready;attackMove.setAttribute('aria-pressed',String(tutorialAttackMovePending));attackMove.textContent=tutorialAttackMovePending?(touchControls?'點擊練習主城下令':'右鍵點練習主城下令'):'指定攻擊移動';attackMove.title=tutorialAttackMovePending?'已進入指定攻擊移動：點練習主城下令，步兵會沿路接戰':'按下後再點練習主城，讓至少 3 名步兵攻擊移動，沿路接戰';attackMove.setAttribute('aria-label',attackMove.title)}
function focusTutorialStep(index:number){if(!game)return;if(index===1){const worker=game.units.find(unit=>unit.team===0&&unit.type==='worker'&&game!.selected.has(unit.id)),node=game.nodes.filter(value=>value.type==='food'||value.type==='wood').sort((a,b)=>Math.hypot(a.x-(worker?.x??0),a.y-(worker?.y??0))-Math.hypot(b.x-(worker?.x??0),b.y-(worker?.y??0)))[0];if(node)renderer.center(node.x,node.y)}else if(index===2){const hq=game.buildings.find(building=>building.team===0&&building.type==='hq');if(hq)renderer.center(hq.x,hq.y)}else if(index===4){const target=game.buildings.find(building=>building.team===1&&building.type==='hq');if(target)renderer.center(target.x,target.y)}}
function closeTutorial(){tutorialActive=false;tutorialAttackMovePending=false;const overlay=document.getElementById('tutorial-overlay')!;overlay.classList.add('hidden');overlay.classList.remove('tutorial-practice');revealBattleResultIfReady()}
{const tutorialStart=document.getElementById('tutorial-start') as HTMLButtonElement;tutorialStart.title='實戰教學共 11 步：前 6 步在練習戰場實作，後 5 步是參考說明；練習敵軍不會主動攻擊';tutorialStart.setAttribute('aria-label',tutorialStart.title)}
document.getElementById('tutorial-start')!.addEventListener('click',async()=>{if(!artLoaded)artLoading.classList.remove('hidden');if(!await artPreload)return;network.close();online=false;started=false;playerTeam=0;tutorialActive=true;tutorialIndex=0;tutorialStepDone=false;tutorialAttackMovePending=false;beginMatch(2,[]);if(game){const home=game.buildings.find(building=>building.team===0&&building.type==="hq"),target=game.buildings.find(building=>building.team===1&&building.type==="hq");if(home&&target){target.x=home.x+(home.x<WORLD.width/2?640:-640);target.y=home.y;target.hp=1}}tutorialInitialInfantry=game?.units.filter(unit=>unit.team===0&&unit.type==='infantry').length??0;const overlay=document.getElementById('tutorial-overlay')!;overlay.classList.add('tutorial-practice');renderTutorial();overlay.classList.remove('hidden')})
document.getElementById('tutorial-back')!.addEventListener('click',()=>{if(tutorialIndex>0){tutorialIndex--;tutorialStepDone=false;tutorialAttackMovePending=false;renderTutorial()}})
document.getElementById('tutorial-attack-move')!.addEventListener('click',()=>{if(tutorialIndex!==4||tutorialStepDone)return;tutorialAttackMovePending=!tutorialAttackMovePending;renderTutorial();syncCommandModeUi()})
document.getElementById('tutorial-next')!.addEventListener('click',()=>{if(!tutorialLessonReady())return;if(tutorialIndex<tutorialSteps.length-1){tutorialIndex++;tutorialStepDone=false;tutorialAttackMovePending=false;focusTutorialStep(tutorialIndex);renderTutorial()}else closeTutorial()})
document.getElementById('tutorial-easy-practice')!.addEventListener('click',()=>{(document.getElementById('match-size') as HTMLSelectElement).value='2';(document.getElementById('ai-difficulty') as HTMLSelectElement).value='easy';matchSize=2;aiDifficulty='easy';closeTutorial();start()})
document.getElementById('tutorial-close')!.addEventListener('click',closeTutorial)
type PlayerActionResult=(ok:boolean,message:string)=>void
const pendingActionCallbacks=new Map<string,PlayerActionResult>()
function finishAction(requestId:string,ok:boolean,message:string){const timer=pendingActionTimers.get(requestId);if(timer)clearTimeout(timer);pendingActionTimers.delete(requestId);pendingActionLabels.delete(requestId);const callback=pendingActionCallbacks.get(requestId);pendingActionCallbacks.delete(requestId);const copy=message|| (ok?'命令已執行':'操作未成功，請檢查資源與條件');toast(copy);callback?.(ok,copy)}
function sendPlayerAction(action:Record<string,unknown>,onResult?:PlayerActionResult){const requestId=`${Date.now()}-${++actionSequence}`,label=actionLabel(action),sent=network.send({type:'action',action,requestId,roundId});if(!sent){const message='命令沒有送出：目前未連線，請檢查房間狀態';toast(message);onResult?.(false,message);return}pendingActionLabels.set(requestId,label);if(onResult)pendingActionCallbacks.set(requestId,onResult);const timer=window.setTimeout(()=>finishAction(requestId,false,`${label}沒有收到房主回覆，請確認房主仍在遊戲中。`),5000);pendingActionTimers.set(requestId,timer);toast(`${label}已送出，等待房主確認`)}
function act(action:Record<string,unknown>,onResult?:PlayerActionResult){if(!game||battleHolding){onResult?.(false,battleHolding?'等待全軍就緒期間無法操作':'目前沒有可操作的戰局');return}// 26 項：停戰期間拆除命令直接擋下並說明（傷害本身也由模擬層擋下）。
if(action.kind==='command'&&action.mode==='demolish'&&game.isCeasefireActive()){const message='停戰期間不能拆除建築。';toast(message);onResult?.(false,message);return}if(online&&(network.authoritative||network.role==='guest'))sendPlayerAction(action,onResult);else if(online&&network.role==='host')onResult?.(false,'房主戰局目前無法送出遠端命令');else if(action.kind==='command')game.command(Number(action.x),Number(action.y),playerTeam,action.ids as number[],action.mode==='attack-move'?'attack-move':action.mode==='patrol'?'patrol':action.mode==='guard'?'guard':action.mode==='rally'?'rally':action.mode==='behavior-attack'?'behavior-attack':action.mode==='behavior-defense'?'behavior-defense':action.mode==='demolish'?'demolish':action.mode==='takeoff'?'takeoff':action.mode==='nuclear-strike'?'nuclear-strike':'move');else if(action.kind==='train')game.train(action.unit as UnitType,playerTeam,Number.isInteger(action.producerId)?Number(action.producerId):undefined);else if(action.kind==='cancel-training')game.cancelTraining(Number(action.producerId),Number(action.queueIndex),playerTeam);else if(action.kind==='advance')game.advance(playerTeam);else if(action.kind==='research')game.research(action.tech as TechId,playerTeam);else if(action.kind==='cancel-research')game.cancelResearch(playerTeam);else if(action.kind==='manufacture-nuclear-bomb')game.manufactureNuclearBomb(playerTeam);else if(action.kind==='cancel-nuclear-bomb')game.cancelNuclearBomb(playerTeam);else if(action.kind==='cancel-b2-reload')game.cancelB2Reload(Number(action.unitId),playerTeam);else if(action.kind==='trade')game.trade(action.deal as TradeDeal,playerTeam);else if(action.kind==='build')game.build(action.building as BuildingType,Number(action.x),Number(action.y),playerTeam,action.ids as number[]);else if(action.kind==='cancel-construction')game.cancelConstruction(Number(action.buildingId),playerTeam);else if(action.kind==='shelter'&&Number.isInteger(action.buildingId)){if(action.enter)game.shelterWorkers(Number(action.buildingId),action.ids as number[],playerTeam);else game.evacuateShelter(Number(action.buildingId),playerTeam)}}
document.querySelector<HTMLButtonElement>('[data-demolish-mode]')!.addEventListener('click',()=>{if(!game)return;if(game.isCeasefireActive()){toast('停戰期間不能拆除建築。');return}const units=game.units.filter(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.type!=='transport');if(!units.length){toast('請先選取拓荒者或作戰部隊，再選擇拆除目標');return}demolishCommandPending=true;patrolCommandPending=false;guardCommandPending=false;toast('拆除模式已開啟：右鍵點選一座己方建築；主城不能拆除');syncCommandModeUi()})
document.querySelectorAll<HTMLButtonElement>('[data-behavior]').forEach(button=>button.addEventListener('click',()=>{if(!game)return;const units=game.units.filter(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.type!=='worker'&&unit.type!=='transport');if(!units.length){toast('請先選取作戰部隊');return}const behavior=button.dataset.behavior;if(behavior==='patrol'){patrolCommandPending=true;guardCommandPending=false;toast('巡邏模式：右鍵指定路線終點');syncCommandModeUi();return}const point=units.reduce((sum,unit)=>({x:sum.x+unit.x/units.length,y:sum.y+unit.y/units.length}),{x:0,y:0}),wasDemolishing=units.some(unit=>unit.demolishTarget);const mode=behavior==='defense'?'behavior-defense':'behavior-attack';act({kind:'command',x:point.x,y:point.y,ids:units.map(unit=>unit.id),mode});toast(wasDemolishing?`已取消拆除；已切換${behavior==='defense'?'防禦':'攻擊'}模式`:`已切換${behavior==='defense'?'防禦':'攻擊'}模式`);updateHud()}))
network.onStatus=message=>{status(message);if(roomReady&&online&&network.role==='guest'&&(message.includes('戰局已開始')||message.includes('房主已將你移出'))){publicInviteConversationPending=false;publicInviteConversationActive=false;joinSequence++;updateJoinRequest(message,false);online=false;roomReady=false;localReady=false;readyButton.classList.add('hidden');roomRoster.classList.add('hidden');chatDock.classList.add('hidden');toast(message);network.close()}}
network.onHandoffAck=ack=>{
  handoffTrace(ack.type==='handoff-position-accepted'?'position-accepted':'ready-accepted',{roundId:ack.roundId,tick:ack.tick,leaderEpoch:ack.leaderEpoch,hash:ack.hash,details:ack.successorPeerId?{successorPeerId:ack.successorPeerId}:ack.peerId?{peerId:ack.peerId}:{}})
  if(ack.type==='handoff-ready-accepted'&&network.role==='host'&&handoffOutstanding&&ack.peerId===handoffOutstanding.peerId&&ack.roundId===handoffOutstanding.roundId&&ack.leaderEpoch===handoffOutstanding.leaderEpoch&&ack.hash===handoffOutstanding.hash&&Math.abs(ack.tick-handoffOutstanding.tick)<=40){handoffOutstanding=null;handoffCandidateStartedAt=Date.now();if(handoffRefreshPending){handoffRefreshPending=false;sendHandoffCheckpoint(Date.now(),'guest-action')}}
}
network.onTransportPacketFailure=(peerId,failures)=>{const reason=failures.map(failure=>failure.reason).join(',');if(game&&started&&(network.authoritative||network.role==='guest')){const now=performance.now();if(now-lastTransportResyncAt>2000){lastTransportResyncAt=now;status(`收到的多人同步分片不完整；正在向${network.authoritative?'權威伺服器':'房主'}要求完整快照。`);requestCheckpointResync(`transport-fragment-${reason}`,game.tick,game.stateHash())}return}status(`多人同步封包重組失敗（${peerId}：${reason}）；此傳輸未完整交付。`)}
network.onPeerJoinNotice=message=>{if(network.role==='host'&&roomReady&&!started)status(message)}
// v1.813（A-22）：加入前洽談的事件處理。訪客在佔席位之前先聊，房主在同一面板回覆。
network.onPreJoinChat=event=>{
  if(event.kind==='opened'){
    preJoinState=preJoinChatOpened(createPreJoinChatState(),{role:'visitor',code:event.code,visitorId:event.visitorId,peerNickname:preJoinInviteNickname,now:Date.now()})
    resetPreJoinModeration()
    preJoinLog().replaceChildren()
    document.getElementById('prejoin-chat-heading')!.textContent=`公開邀請洽談 · ${sanitizePreJoinNickname(preJoinInviteNickname)}`
    setPreJoinStatus(`正在與 ${sanitizePreJoinNickname(preJoinInviteNickname)} 洽談；聊完可按「接受邀請並加入」，或離開洽談。`)
    document.getElementById('prejoin-chat-accept')!.classList.remove('hidden')
    document.getElementById('prejoin-chat-leave')!.classList.remove('hidden')
    document.getElementById('prejoin-chat-leave')!.textContent='離開洽談'
    document.getElementById('prejoin-chat-end')!.classList.add('hidden')
    setPreJoinInputEnabled(true)
    syncPreJoinPanelInfo()
    showPreJoinPanel(true)
    addPreJoinSystem('已連上洽談；對方還沒看到你的席位，接受後才會加入房間。')
    resetPreJoinTimeout()
    return
  }
  if(event.kind==='message'){
    if(preJoinState.phase!=='active')return
    addPreJoinMessage(event.nickname,event.text,true)
    preJoinState=preJoinChatNoteActivity(preJoinState,Date.now())
    resetPreJoinTimeout()
    if(preJoinPanel.classList.contains('hidden'))showPreJoinPanel()
    return
  }
  if(event.kind==='rate-limited'){
    if(preJoinState.phase==='active')addPreJoinSystem(`${event.message}（約 ${Math.max(1,Math.ceil(event.retryAfterMs/1000))} 秒後可再傳）`)
    return
  }
  if(event.kind==='report-received'){
    if(preJoinState.phase==='active'&&preJoinState.visitorId===event.visitorId)addPreJoinSystem(event.message)
    return
  }
  if(event.kind==='visitor-started'){
    if(!online||!roomReady)return
    if(started&&!matchmakingAiGame){network.endPreJoinChat(event.visitorId,'房主已開始戰局，洽談已結束。');return}
    preJoinState=preJoinChatOpened(createPreJoinChatState(),{role:'host',code:network.code,visitorId:event.visitorId,peerNickname:event.nickname,now:Date.now()})
    resetPreJoinModeration()
    preJoinLog().replaceChildren()
    document.getElementById('prejoin-chat-heading')!.textContent=`公開邀請洽談 · ${sanitizePreJoinNickname(event.nickname)}`
    setPreJoinStatus(`${sanitizePreJoinNickname(event.nickname)} 想先聊聊公開邀請；對方尚未加入房間、未佔席位。`)
    document.getElementById('prejoin-chat-accept')!.classList.add('hidden')
    document.getElementById('prejoin-chat-leave')!.classList.add('hidden')
    document.getElementById('prejoin-chat-end')!.classList.remove('hidden')
    setPreJoinInputEnabled(true)
    syncPreJoinPanelInfo()
    showPreJoinPanel()
    addPreJoinSystem(`${sanitizePreJoinNickname(event.nickname)} 進來洽談了；對方接受邀請後才會加入房間。`)
    toast(`${sanitizePreJoinNickname(event.nickname)} 想先聊聊公開邀請。`)
    resetPreJoinTimeout()
    return
  }
  if(event.kind==='visitor-left'){
    if(preJoinState.phase==='active'&&preJoinState.role==='host'&&preJoinState.visitorId===event.visitorId)endPreJoinLocal('visitor-left')
    return
  }
  if(event.kind==='ended'){
    if(preJoinState.phase!=='active')return
    endPreJoinLocal(event.reason==='room-ended'?'room-ended':event.reason==='error'?'error':'ended-by-host',event.message)
  }
}
network.onInviteStatus=result=>{const button=document.getElementById('publish-invite') as HTMLButtonElement;if(result.published!==undefined)button.dataset.published=String(result.published);if(result.published!==undefined)hostPublicConsent=result.published===true;button.textContent=button.dataset.published==='true'?'取消公開邀請':'公開邀請';button.disabled=false;button.removeAttribute('aria-busy');updateMatchmakingButton();updateLobbyStage();syncRoomActionInfo();status(result.message);toast(result.message);void refreshPublicInvites()}
network.onMatchStatus=result=>{status(result.message);if(result.ok)void refreshPublicHistory()}
// 第 76 輪：網路連線品質資訊正確化（只改 main.ts，不新增按鈕）
// 原本上方延遲徽章顯示原始 peer 代號與毫秒、只用顏色分級，且
// 門檻（120/250 ms）與房間名冊（80/180 ms）不一致；房主多人時
// 徽章被最後測到的一位覆寫，看不出誰最慢；測量停了舊數字也不
// 過期；約每 2 秒更新文字還會讓朗讀一直播報。以下改顯示對象
// 名稱與白話分級（與名冊同門檻）、多人顯示最慢一位、過期標示
// 測量中斷，文字只在分級或數值明顯變化時更新。全部本機顯示。
const networkLatencyPeers=new Map<string,{milliseconds:number,at:number,label:string}>()
let networkLatencyShown={text:'',bucket:'',subject:'',milliseconds:-1,at:0}
function networkLatencyBucket(milliseconds:number){return milliseconds<=80?'順暢':milliseconds<=180?'普通':'延遲偏高'}
function networkLatencyLabel(peerId:string){
  if(peerId==='權威伺服器'||network.authoritative)return'伺服器'
  if(network.role==='host'){const team=hostHumans.get(peerId);if(team!==undefined)return`${peerNicknames.get(peerId)??`玩家 ${team+1}`}（席位 ${team+1}）`}
  const host=lobbyPlayers.find(player=>player.team===0)
  return host?.nickname?`房主 ${host.nickname}`:'房主'
}
function renderNetworkLatencyBadge(){
  const badge=document.getElementById('network-quality');if(!badge)return
  const now=Date.now()
  for(const [peerId,entry] of networkLatencyPeers)if(now-entry.at>8000)networkLatencyPeers.delete(peerId)
  const entries=[...networkLatencyPeers.values()].sort((a,b)=>b.milliseconds-a.milliseconds)
  if(!entries.length)return
  const worst=entries[0],bucket=networkLatencyBucket(worst.milliseconds)
  const subject=entries.length>1?`最慢 ${worst.label}`:worst.label
  const text=`${subject} ${Math.round(worst.milliseconds)} ms · ${bucket}`
  const advice=bucket==='延遲偏高'?'；延遲偏高時操作反應會變慢，可靠近路由器、改用有線網路或手機熱點再試':bucket==='普通'?'；目前可用，偶爾可能感覺操作慢半拍':'；連線順暢'
  badge.title=`網路連線品質：${text}。分級與房間名冊相同（80 ms 以下順暢、81–180 ms 普通、超過 180 ms 延遲偏高），約每 2 秒測量一次${entries.length>1?`，目前顯示 ${entries.length} 位戰友中最慢的一位`:''}${advice}`
  badge.setAttribute('aria-label',badge.title)
  badge.classList.remove('hidden','quality-good','quality-warn','quality-bad')
  badge.classList.add(bucket==='順暢'?'quality-good':bucket==='普通'?'quality-warn':'quality-bad')
  const changed=bucket!==networkLatencyShown.bucket||subject!==networkLatencyShown.subject||Math.abs(worst.milliseconds-networkLatencyShown.milliseconds)>=20||now-networkLatencyShown.at>=10000
  if(changed){badge.textContent=text;networkLatencyShown={text,bucket,subject,milliseconds:worst.milliseconds,at:now}}
}
function noteNetworkLatency(peerId:string,milliseconds:number){
  if(!Number.isFinite(milliseconds))return
  networkLatencyPeers.set(peerId,{milliseconds:Math.max(0,milliseconds),at:Date.now(),label:networkLatencyLabel(peerId)})
  renderNetworkLatencyBadge()
}
window.setInterval(()=>{
  if(!online||!networkLatencyPeers.size)return
  const badge=document.getElementById('network-quality');if(!badge||badge.classList.contains('hidden'))return
  const latest=Math.max(...[...networkLatencyPeers.values()].map(entry=>entry.at))
  if(Date.now()-latest<=7000){renderNetworkLatencyBadge();return}
  networkLatencyPeers.clear();networkLatencyShown={text:'',bucket:'',subject:'',milliseconds:-1,at:0}
  badge.textContent='延遲測量中斷 · 等待回應'
  badge.classList.remove('quality-good','quality-bad');badge.classList.add('quality-warn')
  badge.title='網路連線品質：已超過 7 秒沒有收到延遲回應，連線可能正在中斷；請先等待自動重連，或從戰場選單重新加入房間。舊的延遲數字已清除，不會誤導'
  badge.setAttribute('aria-label',badge.title)
},2000)
network.onLatency=(peerId,milliseconds)=>{if(!online)return;noteNetworkLatency(peerId,milliseconds);if(network.authoritative){lobbyLatencies.set(network.team,Math.round(milliseconds));if(roomReady&&!started)renderLobbyControls()}else if(network.role==='host'){const team=hostHumans.get(peerId);if(team!==undefined){lobbyLatencies.set(team,Math.round(milliseconds));const now=Date.now();if(roomReady&&!started&&now-lastLobbyLatencyBroadcast>=4000){lastLobbyLatencyBroadcast=now;broadcastPeerLobby()}}}else if(network.role==='guest'){lobbyLatencies.set(network.team,Math.round(milliseconds));if(roomReady&&!started)renderLobbyControls()}}
network.onHostPromoted=handoff=>{
  const pending=pendingHandoff
  const roundMatches=Boolean(pending&&pending.roundId===handoff.roundId),epochMatches=Boolean(pending&&pending.leaderEpoch===handoff.leaderEpoch-1),tickMatches=Boolean(pending&&pending.checkpoint.state.tick===handoff.tick),rosterMatches=Boolean(pending&&handoffGuestsMatchRoster(pending.roster,handoff.peerId,handoff.guests))
  handoffTrace('promotion-received',{roundId:handoff.roundId,tick:handoff.tick,leaderEpoch:handoff.leaderEpoch,hash:handoff.evidence?.readyHash,details:{pendingCheckpoint:Boolean(pending),roundMatches,epochMatches,tickMatches,rosterMatches,readyGuests:handoff.guests.length,pendingTick:pending?.checkpoint.state.tick,pendingHash:pending?.checkpoint.hash,evidence:handoff.evidence}})
  if(!pending||!roundMatches||!epochMatches||!tickMatches||!rosterMatches){handoffTrace('promotion-rejected',{roundId:handoff.roundId,tick:handoff.tick,leaderEpoch:handoff.leaderEpoch,details:{roundMatches,epochMatches,tickMatches,rosterMatches}});status('接手快照與訊號席位不一致；戰局已保留暫停，不能安全續局。');showBattleGate('接手快照驗證失敗；房間將結束，請重新建立連線。');return false}
  const checkpoint=pending.checkpoint,state=checkpoint.state,nextGame=new RTSGame(state.factions[0],state.factions[1]??'jianguo',state.aiEnabled,state.factions.length,state.aiTeams,state.alliances,state.mapId,state.aiDifficulty??'standard',state.nuclearEraEnabled===true)
  const restored=nextGame.restoreCheckpoint(checkpoint),restoredHash=restored?nextGame.stateHash():'' ,hashMatches=restored&&restoredHash===checkpoint.hash,dedupRestored=hashMatches&&guestActionDedup.restore(pending.actionDedup)
  handoffTrace('promotion-restore-check',{roundId:handoff.roundId,tick:handoff.tick,leaderEpoch:handoff.leaderEpoch,hash:checkpoint.hash,details:{restored,hashMatches,dedupRestored,restoredHash}})
  if(!restored||!hashMatches||!dedupRestored){status('完整戰局快照還原失敗；已停止模擬以避免分歧。');showBattleGate('房主接手驗證失敗；房間將結束並停止模擬。');return false}
  game=nextGame;playerTeam=handoff.team as Team;roomCapacity=network.capacity as 2|4|6|8;game.selected.clear();roundId=handoff.roundId;hostLeaderEpoch=handoff.leaderEpoch;matchRecordConsent=pending.matchRecordConsent?{hostTeam:pending.matchRecordConsent.hostTeam,host:pending.matchRecordConsent.host,guests:new Map(pending.matchRecordConsent.guests)}:null;pendingHandoff=null
  const connected=new Set(handoff.guests)
  hostHumans.clear();peerProtocolVersions.clear();peerFactions.clear();peerNicknames.clear();peerReady.clear();originalHumanSeats.clear();originalHumanSeats.add(playerTeam)
  peerProtocolVersions.clear();for(const seat of pending.roster)if(connected.has(seat.peerId)){hostHumans.set(seat.peerId,seat.team);peerFactions.set(seat.peerId,seat.faction);peerNicknames.set(seat.peerId,seat.nickname);peerProtocolVersions.set(seat.peerId,GAME_PROTOCOL_VERSION);originalHumanSeats.add(seat.team)}
  const represented=new Set<Team>([playerTeam,...hostHumans.values()]);game.setAiTeams(game.playerNames.map((_,team)=>team as Team).filter(team=>!represented.has(team)))
  peerCheckpoints.clear();peerSnapshotCounts.clear();peerSnapshotHashHistory.clear();peerSnapshotHashReportAt.clear();peerResyncPending.clear();peerReady.clear();snapshotGuard.reset();clearBattleGate();clearConnectionState();battleRecovery=false;lastHostSnapshot=performance.now();updateHud();handoffTrace('promotion-complete',{roundId:handoff.roundId,tick:handoff.tick,leaderEpoch:handoff.leaderEpoch,hash:checkpoint.hash,details:{remainingHumanGuests:hostHumans.size}});status(`已接手第 ${playerTeam+1} 席成為房主；完整快照 tick ${handoff.tick} 已還原。`);toast('原房主離線，戰局已由已同步玩家接手。');return true
}
network.onPeerJoined=(peerId,team)=>{const seat=team as Team;hostHumans.set(peerId,seat);peerReady.set(peerId,false);// 24 項：訪客的公開戰績同意以「加入當下邀請是否已公開」為準，
// 只記第一次加入，斷線重連不重設（重連時邀請早已下架）。
if(!peerPublicConsent.has(peerId))peerPublicConsent.set(peerId,hostPublicConsent);if(matchmakingAiGame&&started&&game){pendingChallengePeer=peerId;network.send({type:'matchmaking-wait',nickname:playerNickname()},peerId)}else if(started&&game)game.setAiTeams(Array.from({length:network.capacity-1},(_,i)=>i+1).filter(t=>![...hostHumans.values()].includes(t as Team)) as Team[]);else broadcastPeerLobby()}
network.onPeerLeft=peerId=>{battleReadyPeers.delete(peerId);peerProtocolVersions.delete(peerId);peerSnapshotSendFailureNoticeAt.delete(peerId);resolvePeerSnapshotSendFailureNotice(peerId);if(rematchProposal?.electorate.has(peerId))cancelHostRematch('原真人席位離線；再戰提議已取消，房間仍保留。');if(ceasefireProposal&&ceasefireProposalAfterMemberLeft(ceasefireProposal,hostHumans.get(peerId)??-1))cancelHostCeasefire('有玩家離線，停戰提議已取消；已生效的停戰不受影響。');if(pendingCeasefireRequest?.peerId===peerId){pendingCeasefireRequest=null;ceasefirePrompt.classList.add('hidden');toast('提議停戰的玩家已離線；戰局繼續。')}releaseReadyBattle();if(pendingChallengePeer===peerId){pendingChallengePeer=null;document.getElementById('challenge-prompt')!.classList.add('hidden')}const team=hostHumans.get(peerId);hostHumans.delete(peerId);if(handoffOutstanding?.peerId===peerId){handoffOutstanding=null;handoffCandidatePeerId=''}peerCheckpoints.delete(peerId);peerSnapshotCounts.delete(peerId);peerSnapshotHashHistory.delete(peerId);peerSnapshotHashReportAt.delete(peerId);peerResyncPending.delete(peerId);peerReady.delete(peerId);peerConversation.delete(peerId);peerFactions.delete(peerId);if(game&&started&&team!==undefined){const seatCount=matchmakingAiGame?game.playerNames.length:network.capacity;game.setAiTeams(Array.from({length:seatCount-1},(_,i)=>i+1).filter(t=>![...hostHumans.values()].includes(t as Team)) as Team[]);status(`玩家 ${peerId} 離線；空席由 AI 接手`)}else{broadcastPeerLobby();status(`玩家 ${peerId} 已離開房間`)}}
network.onReady=peerId=>{clearConnectionState();if(network.authoritative){renderLobbyControls();return}if(network.role==='host'){if(matchmakingAiGame&&started&&game){pendingChallengePeer=peerId;network.send({type:'matchmaking-wait',nickname:playerNickname()},peerId);return}if(started&&game){if(peerProtocolVersions.get(peerId)!==GAME_PROTOCOL_VERSION){status(`玩家 ${peerId} 已連線，正在確認遊戲版本相容性。`);return}const team=hostHumans.get(peerId);if(team!==undefined)game.setFaction(team,peerFactions.get(peerId)??'jianguo');const sent=sendPeerCheckpoint(peerId,'start',true);status(sent?`玩家 ${peerId} 已重連，正在同步戰局`:`玩家 ${peerId} 已重連，但戰局快照傳送失敗`);return}broadcastPeerLobby(peerId)}else{document.getElementById('reconnect')!.classList.add('hidden');network.send({type:'hello',protocolVersion:GAME_PROTOCOL_VERSION,faction:chosen,nickname:network.seatNickname||playerNickname()});if(publicInviteConversationActive)network.send({type:'conversation',active:true});if(localReady)network.send({type:'ready',ready:true});renderLobbyControls()}}
network.onDisconnect=()=>{finishP2PReplayTransfer();if(online&&started&&(network.role==='guest'||network.authoritative)&&connectionState==='connected'){connectionState='transient';disconnectStartedAt=Date.now()}if(online&&started&&network.role==='guest'&&!network.authoritative&&game?.winner===null&&!game?.draw)hostUnavailable('與房主的聯繫中斷，戰局已暫停，正在等待房主恢復或已同步玩家接手。');if(joinAttemptPending&&!started){publicInviteConversationPending=false;publicInviteConversationActive=false;joinSequence++;updateJoinRequest('挑戰連線中斷，請重新加入或選擇其他對手。',false);online=false;roomReady=false;network.close()}if(online){status('連線中斷');const badge=document.getElementById('network-quality')!;networkLatencyPeers.clear();networkLatencyShown={text:'',bucket:'',subject:'',milliseconds:-1,at:0};badge.textContent='連線中斷';badge.title='網路連線品質：連線已中斷，舊的延遲數字已清除；可等待自動重連，或從戰場選單重新加入房間';badge.setAttribute('aria-label',badge.title);badge.classList.remove('hidden','quality-good','quality-warn');badge.classList.add('quality-bad');if(network.role==='guest'||network.authoritative){document.getElementById('reconnect')!.classList.remove('hidden');toast('連線已中斷；可從戰場選單重新加入房間')}}}
network.onConnectionState=state=>{if(state.kind==='duplicate'){toast(state.message);status(state.message);return}if(!online)return;setConnectionState(state.kind,state.message)}
function hostReceiveChat(peerId:string,team:number,p:Record<string,unknown>){
  const text=String(p.text??'').trim().slice(0,240);if(!text)return
  const messageId=typeof p.messageId==='string'&&p.messageId.length<=128?p.messageId:'',nickname=String(p.nickname||peerNicknames.get(peerId)||`玩家 ${team+1}`).slice(0,16),recipientTeam=Number.isInteger(p.toTeam)?Number(p.toTeam):undefined,connectedTeams=new Set([playerTeam,...hostHumans.values()])
  if(recipientTeam!==undefined&&(recipientTeam===team||!connectedTeams.has(recipientTeam as Team))){if(messageId)network.send({type:'chat-error',messageId,message:'收件人已離開房間，請重新選擇。'},peerId);return}
  const targetPeers=[...hostHumans].filter(([targetPeer,targetTeam])=>targetPeer!==peerId&&(recipientTeam===undefined||targetTeam===recipientTeam)),existing=messageId?chatDeliveries.get(messageId):undefined
  if(existing){if(existing.sourcePeerId!==peerId||existing.packet.team!==team||existing.packet.text!==text||existing.packet.toTeam!==recipientTeam){network.send({type:'chat-error',messageId,message:'訊息識別碼已被使用，請重新送出。'},peerId);return}for(const [targetPeer,targetTeam] of hostHumans)if(targetPeer!==peerId&&existing.targets.has(targetTeam)&&!existing.acked.has(targetTeam))network.send(existing.packet,targetPeer);finishHostChatDelivery(messageId,existing);return}
  const completed=messageId?completedChatDeliveries.get(messageId):undefined
  if(completed){if(completed.sourcePeerId===peerId&&completed.team===team&&completed.text===text&&completed.toTeam===recipientTeam)network.send({type:'chat-status',messageId,delivered:completed.delivered,total:completed.total,complete:true},peerId);else network.send({type:'chat-error',messageId,message:'訊息識別碼已被使用，請重新送出。'},peerId);return}
  const rate=chatRateLimiter.consume(peerId,performance.now())
  if(!rate.allowed){if(messageId)network.send({type:'chat-error',messageId,message:`聊天訊息送得太快，請等 ${Math.max(1,Math.ceil(rate.retryAfterMs/1000))} 秒再傳。`},peerId);return}
  const hostIsRecipient=recipientTeam===undefined||recipientTeam===playerTeam
  if(!messageId){if(hostIsRecipient)addChatMessage(nickname,text,true,team,undefined,undefined,recipientTeam);if(recipientTeam===playerTeam)return;for(const [targetPeer] of targetPeers)network.send({type:'chat',nickname,team,text,...(recipientTeam===undefined?{}:{toTeam:recipientTeam})},targetPeer);return}
  const targets=recipientTeam===undefined?[playerTeam,...targetPeers.map(([,targetTeam])=>targetTeam)]:[recipientTeam],initialAcks=hostIsRecipient?[playerTeam]:[],packet:ChatPacket={type:'chat',messageId,nickname,team,text,...(recipientTeam===undefined?{}:{toTeam:recipientTeam})};if(hostIsRecipient)addChatMessage(nickname,text,true,team,messageId,`已送達 ${initialAcks.length}/${targets.length}`,recipientTeam);const delivery=addChatDelivery(packet,targets.length,targets,peerId,initialAcks);for(const [targetPeer] of targetPeers)network.send(packet,targetPeer);finishHostChatDelivery(messageId,delivery)
}
function hostReceiveChatAck(peerId:string,p:Record<string,unknown>){if(typeof p.messageId!=='string')return;const delivery=chatDeliveries.get(p.messageId),team=hostHumans.get(peerId);if(!delivery||team===undefined||!delivery.targets.has(team))return;delivery.acked.add(team);finishHostChatDelivery(p.messageId,delivery)}
function receiveChat(p:Record<string,unknown>){const text=typeof p.text==='string'?p.text.slice(0,240):'',team=Number.isInteger(p.team)?Number(p.team):undefined,recipientTeam=Number.isInteger(p.toTeam)?Number(p.toTeam):undefined;if(!text)return;if(recipientTeam!==undefined&&recipientTeam!==playerTeam&&team!==playerTeam)return;const messageId=typeof p.messageId==='string'&&p.messageId.length<=128?p.messageId:undefined;const nickname=String(p.nickname||`玩家 ${(team??0)+1}`).slice(0,16);if(!messageId){addChatMessage(nickname,text,true,team,undefined,undefined,recipientTeam);return}if(team===playerTeam){addChatMessage(nickname,text,false,team,messageId,undefined,recipientTeam);if(network.authoritative&&Number.isInteger(p.recipientCount)){const delivery=chatDeliveries.get(messageId);if(delivery){delivery.total=Math.max(1,Number(p.recipientCount));const acked=authorityChatAcks.get(messageId)?.size??0;setChatDeliveryStatus(messageId,acked,delivery.total,acked>=delivery.total)}}return}addChatMessage(nickname,text,true,team,messageId,undefined,recipientTeam);if(network.authoritative){const total=Number.isInteger(p.recipientCount)?Math.max(1,Number(p.recipientCount)):Math.max(1,(game?.factions.length??2)-1||1),teams=authorityChatAcks.get(messageId)??new Set<number>();authorityChatAcks.set(messageId,teams);setChatDeliveryStatus(messageId,teams.size,total,teams.size>=total)}network.send({type:'chat-ack',messageId})}
function receiveAuthorityChatAck(p:Record<string,unknown>){if(typeof p.messageId!=='string'||!Number.isInteger(p.team))return;const delivery=chatDeliveries.get(p.messageId);if(!delivery)return;const acked=authorityChatAcks.get(p.messageId)??new Set<number>();acked.add(Number(p.team));authorityChatAcks.set(p.messageId,acked);const total=Number.isInteger(p.recipientCount)?Math.max(1,Number(p.recipientCount)):delivery.total;setChatDeliveryStatus(p.messageId,acked.size,total,acked.size>=total)}
function finishP2PReplayTransfer(message?:string){if(p2pReplayTransfer)window.clearTimeout(p2pReplayTransfer.timer);if(p2pReplayRequestTimeout)window.clearTimeout(p2pReplayRequestTimeout);p2pReplayTransfer=null;p2pReplayRequestTimeout=0;p2pReplayRequestId='';const button=document.getElementById('download-multiplayer-replay');if(button)button.textContent='下載多人戰局重播';if(message)toast(message)}
function downloadMultiplayerReplay(replay:unknown){if(!replay||typeof replay!=='object'){toast('多人重播資料無法讀取');return}const serialized=JSON.stringify(replay);if(!serialized){toast('多人重播資料無法轉成檔案');return}downloadJsonFile(serialized,'nanhai-multiplayer-replay');toast('多人戰局重播檔已下載；結束多人戰局後可從戰場選單載入播放')}
function startP2PReplayTransfer(p:Record<string,unknown>){
  if(network.role!=='guest'||typeof p.requestId!=='string'||p.requestId!==p2pReplayRequestId)return false
  const chunkCount=Number(p.chunkCount),totalChars=Number(p.totalChars)
  if(!Number.isInteger(p.chunkCount)||!Number.isInteger(p.totalChars)||totalChars<=0||totalChars>P2P_REPLAY_MAX_CHARS||chunkCount!==Math.ceil(totalChars/P2P_REPLAY_CHUNK_SIZE)){
    finishP2PReplayTransfer('房主傳來的重播長度資訊無效，請重新下載。');return true
  }
  if(p2pReplayTransfer)window.clearTimeout(p2pReplayTransfer.timer)
  if(p2pReplayRequestTimeout)window.clearTimeout(p2pReplayRequestTimeout)
  p2pReplayRequestTimeout=0
  const transfer={id:p.requestId,parts:Array<string|undefined>(chunkCount),received:0,length:totalChars,timer:0}
  transfer.timer=window.setTimeout(()=>finishP2PReplayTransfer('多人重播傳輸逾時，請再試一次。'),60_000)
  p2pReplayTransfer=transfer
  const button=document.getElementById('download-multiplayer-replay');if(button)button.textContent='接收重播 0%'
  return true
}
function receiveP2PReplayChunk(p:Record<string,unknown>){
  if(network.role!=='guest'||!p2pReplayTransfer||p.requestId!==p2pReplayTransfer.id)return false
  const transfer=p2pReplayTransfer,index=Number.isInteger(p.index)?Number(p.index):-1,data=p.data
  const expectedLength=index===transfer.parts.length-1?transfer.length-index*P2P_REPLAY_CHUNK_SIZE:P2P_REPLAY_CHUNK_SIZE
  if(!Number.isInteger(p.index)||index<0||index>=transfer.parts.length||typeof data!=='string'||data.length!==expectedLength){
    finishP2PReplayTransfer('多人重播分段資料無效，請重新下載。');return true
  }
  if(transfer.parts[index]!==undefined&&transfer.parts[index]!==data){finishP2PReplayTransfer('多人重播分段資料重複且內容不一致，請重新下載。');return true}
  if(transfer.parts[index]===undefined){
    transfer.parts[index]=data;transfer.received++
    const button=document.getElementById('download-multiplayer-replay');if(button)button.textContent=`接收重播 ${Math.floor(transfer.received/transfer.parts.length*100)}%`
  }
  if(transfer.received===transfer.parts.length){
    const serialized=transfer.parts.join('')
    if(serialized.length!==transfer.length){finishP2PReplayTransfer('多人重播資料長度不符，無法下載。');return true}
    finishP2PReplayTransfer()
    try{downloadMultiplayerReplay(JSON.parse(serialized))}catch{toast('多人重播資料格式錯誤，無法下載。')}
  }
  return true
}
function sendP2PReplay(peerId:string,requestId:string){
  if(!game||!started)return
  requestId=requestId.slice(0,96)
  if(activeP2PReplayExports.has(peerId)){network.send({type:'replay-transfer-error',requestId,message:'房主正在傳送另一份重播，請稍後再試。'},peerId);return}
  const replay=game.replayData()
  if(!replay){network.send({type:'replay-transfer-error',requestId,message:game.replayRecordingOverflowed?'重播指令超過儲存上限，這場多人戰局無法下載':'目前無法匯出這場多人重播'},peerId);return}
  const serialized=JSON.stringify(replay)
  if(serialized.length>P2P_REPLAY_MAX_CHARS){network.send({type:'replay-transfer-error',requestId,message:'重播檔超過 P2P 傳輸上限，請由房主直接下載。'},peerId);return}
  const chunks=Array.from({length:Math.ceil(serialized.length/P2P_REPLAY_CHUNK_SIZE)},(_,index)=>serialized.slice(index*P2P_REPLAY_CHUNK_SIZE,(index+1)*P2P_REPLAY_CHUNK_SIZE))
  if(!network.send({type:'replay-transfer-start',requestId,chunkCount:chunks.length,totalChars:serialized.length},peerId))return
  activeP2PReplayExports.add(peerId)
  let index=0;const startedAt=performance.now()
  const sendNext=()=>{
    if(!hostHumans.has(peerId)||index>=chunks.length){activeP2PReplayExports.delete(peerId);return}
    if(network.send({type:'replay-transfer-chunk',requestId,index,data:chunks[index]},peerId)){index++;window.setTimeout(sendNext,25)}
    else if(performance.now()-startedAt<45_000)window.setTimeout(sendNext,100)
    else{activeP2PReplayExports.delete(peerId);network.send({type:'replay-transfer-error',requestId,message:'多人重播傳輸逾時，請稍後再試。'},peerId)}
  }
  sendNext()
}
network.onPacket=(packet,peerId)=>{
  if(!packet||typeof packet!=='object')return
  const p=packet as Record<string,unknown>
  if(p.type==='protocol-rejected'&&network.role==='guest'){pendingStart=null;const reason=typeof p.message==='string'?p.message:'房間遊戲版本不相容；請重新整理後再加入。';network.close();status(reason);toast(reason);return}
  if(p.type==='host-handoff-checkpoint'&&network.role==='guest'&&p.checkpoint&&typeof p.checkpoint==='object'&&Number.isSafeInteger(p.roundId)&&Number(p.roundId)>=0&&Number.isSafeInteger(p.leaderEpoch)&&Number(p.leaderEpoch)>=0&&Number.isInteger(p.hostTeam)){
    const checkpoint=p.checkpoint as GameCheckpoint
    handoffTrace('checkpoint-received',{roundId:Number(p.roundId),tick:Number(checkpoint.state?.tick),leaderEpoch:Number(p.leaderEpoch),hash:typeof checkpoint.hash==='string'?checkpoint.hash:undefined,details:{checkpointVersion:checkpoint.version}})
    const roster=validateHandoffRoster(p.roster,checkpoint.state?.factions?.length??0,Object.keys(FACTIONS) as Faction[])
    if(checkpoint.version!==GAME_PROTOCOL_VERSION||!checkpoint.state||!Number.isSafeInteger(checkpoint.state.tick)||checkpoint.state.tick<0||!Number.isInteger(p.hostTeam)||Number(p.hostTeam)<0||Number(p.hostTeam)>=checkpoint.state.factions.length||!roster||!roster.some(seat=>seat.peerId===`p${network.team}`&&seat.team===network.team)){handoffTrace('checkpoint-rejected-shape',{roundId:Number(p.roundId),tick:Number(checkpoint.state?.tick),leaderEpoch:Number(p.leaderEpoch),hash:typeof checkpoint.hash==='string'?checkpoint.hash:undefined,details:{checkpointVersion:checkpoint.version,hasState:Boolean(checkpoint.state),rosterValid:Boolean(roster)}});return}
    const successor=chooseHandoffSuccessor(roster.map(seat=>({team:seat.team,peerId:seat.peerId,connected:true,human:true})),Number(p.hostTeam))
    if(!successor||successor.team!==network.team){handoffTrace('checkpoint-rejected-not-successor',{roundId:Number(p.roundId),tick:checkpoint.state.tick,leaderEpoch:Number(p.leaderEpoch),hash:checkpoint.hash,details:{eligibleSuccessorFound:Boolean(successor),localSeatIsSuccessor:false}});return}
    const candidate=new RTSGame(checkpoint.state.factions[0],checkpoint.state.factions[1]??'jianguo',checkpoint.state.aiEnabled,checkpoint.state.factions.length,checkpoint.state.aiTeams,checkpoint.state.alliances,checkpoint.state.mapId,checkpoint.state.aiDifficulty??'standard',checkpoint.state.nuclearEraEnabled===true)
    const restored=candidate.restoreCheckpoint(checkpoint),restoredHash=restored?candidate.stateHash():''
    if(!restored||restoredHash!==checkpoint.hash){handoffTrace('checkpoint-rejected-restore',{roundId:Number(p.roundId),tick:checkpoint.state.tick,leaderEpoch:Number(p.leaderEpoch),hash:checkpoint.hash,details:{restored,restoredHash}});return}
    const actionDedup=p.actionDedup,rawConsent=p.matchRecordConsent,validatedActionDedup=createActionDedup()
    // Validate against an isolated table; malformed consent metadata below must
    // not replace the live guest dedup state before the handoff is accepted.
    if(!actionDedup||typeof actionDedup!=='object'||!validatedActionDedup.restore(actionDedup)){handoffTrace('checkpoint-rejected-dedup',{roundId:Number(p.roundId),tick:checkpoint.state.tick,leaderEpoch:Number(p.leaderEpoch),hash:checkpoint.hash});return}
    const consentResult=validateHandoffMatchRecordConsent(rawConsent,checkpoint.state.factions.length)
    if(!consentResult.ok){handoffTrace('checkpoint-rejected-consent',{roundId:Number(p.roundId),tick:checkpoint.state.tick,leaderEpoch:Number(p.leaderEpoch),hash:checkpoint.hash});return}
    const consent=consentResult.consent as {hostTeam:Team;host:boolean;guests:Array<[Team,boolean]>}|null
    pendingHandoff={checkpoint,roundId:Number(p.roundId),leaderEpoch:Number(p.leaderEpoch),roster:roster.map(seat=>({...seat,team:seat.team as Team})),actionDedup:validatedActionDedup.snapshot(),matchRecordConsent:consent}
    const readySent=network.confirmHandoffReady(Number(p.roundId),checkpoint.state.tick,Number(p.leaderEpoch),checkpoint.hash)
    handoffTrace('ready-sent',{roundId:Number(p.roundId),tick:checkpoint.state.tick,leaderEpoch:Number(p.leaderEpoch),hash:checkpoint.hash,details:{readySent}})
    return
  }
  if(p.type==='replay-data'){
    if(!p.replay||typeof p.replay!=='object'){toast(String(p.message??'目前無法匯出這場多人重播'));return}
    downloadMultiplayerReplay(p.replay)
    return
  }
  if(p.type==='replay-transfer-start'&&startP2PReplayTransfer(p))return
  if(p.type==='replay-transfer-chunk'&&receiveP2PReplayChunk(p))return
  if(p.type==='replay-transfer-error'&&network.role==='guest'&&p.requestId===p2pReplayRequestId){finishP2PReplayTransfer(String(p.message??'目前無法匯出這場多人重播'));return}
  if(p.type==='start'&&network.authoritative)document.getElementById('download-multiplayer-replay')?.classList.remove('hidden')
  if(network.authoritative){
    if(p.type==='battle-audio'){if((p.roundId??0)===roundId)playReplicatedBattleAudio(p.events);return}
    if((p.roundId??0)===roundId&&Array.isArray(p.audioEvents))playReplicatedBattleAudio(p.audioEvents)
    // 26 項：權威伺服器是停戰的權威端，客戶端只收提議／進度／取消／生效通知。
    if(handleCeasefirePacket(p))return
    if(p.type==='chat'&&typeof p.text==='string'){receiveChat(p);return}
    if(p.type==='chat-error'&&typeof p.messageId==='string'&&typeof p.message==='string'){rejectChatMessage(p.messageId,p.message);return}
    if(p.type==='chat-ack'){receiveAuthorityChatAck(p);return}
    if(p.type==='action-accepted'&&(p.roundId??roundId)===roundId){const requestId=String(p.requestId??'');finishAction(requestId,true,String(p.message??`${pendingActionLabels.get(requestId)??'遊戲'}命令已接受`));return}
    if(p.type==='error'&&p.requestId&&(p.roundId??roundId)===roundId){finishAction(String(p.requestId),false,String(p.message??'操作未成功，請檢查資源與條件'));return}
    if(p.type==='start'&&p.state){void receiveStartCheckpoint(p.state as GameCheckpoint,`權威戰局進行中 · 席位 ${network.team+1}`,undefined,Number.isInteger(p.roundId)?Number(p.roundId):roundId)}
    else if(p.type==='snapshot'&&p.state&&game&&(p.roundId??roundId)===roundId){const selected=[...game.selected],cp=p.state as GameCheckpoint,acceptable=snapshotGuard.canAccept(roundId,cp.state.tick);if(acceptable&&game.restoreCheckpoint(cp)){snapshotGuard.commit(roundId,cp.state.tick);noteHostSnapshot();authorityCheckpoint=cp;game.selected=new Set(selected.filter(id=>game!.units.some(u=>u.id===id)||game!.buildings.some(b=>b.id===id)));updateHud();reportGuestSnapshotHash()}else if(acceptable)requestCheckpointResync('full-checkpoint-rejected',cp.state.tick,cp.hash)}
    else if(p.type==='snapshot-delta'&&p.delta&&game&&(p.roundId??roundId)===roundId){const delta=p.delta as GameCheckpointDelta,next=authorityCheckpoint&&applyCheckpointDelta(authorityCheckpoint,delta),tick=Number(delta.fields?.tick??game.tick);if(!next){requestCheckpointResync('delta-reconstruction-rejected',tick,delta.hash);return}const selected=[...game.selected],acceptable=snapshotGuard.canAccept(roundId,next.state.tick);if(acceptable&&game.restoreCheckpoint(next)){snapshotGuard.commit(roundId,next.state.tick);noteHostSnapshot();authorityCheckpoint=next;game.selected=new Set(selected.filter(id=>game!.units.some(u=>u.id===id)||game!.buildings.some(b=>b.id===id)));updateHud();reportGuestSnapshotHash()}else if(acceptable)requestCheckpointResync('delta-checkpoint-rejected',next.state.tick,next.hash)}
    return
  }
  if(network.role==='host'){
    const team=hostHumans.get(peerId);if(team===undefined)return
    if(p.type==='export-replay'&&p.roundId===roundId&&typeof p.requestId==='string'&&started&&game){sendP2PReplay(peerId,p.requestId);return}
    if(p.type==='rematch-request'&&p.roundId===roundId&&typeof p.requestId==='string'&&rematchAvailable()){if(rematchProposal)return;if(pendingRematchRequest?.id===p.requestId)return;pendingRematchRequest={id:p.requestId,peerId,team};setRematchCopy(`${ceasefireTeamLabel(team)} 提議與原班人馬再戰。接受後會開案，仍須所有真人席位同意才開新局，約 30 秒無人回覆提議自動取消；婉拒則提議取消，全員仍留在原房間。`,true);return}
    if(p.type==='rematch-vote'&&p.roundId===roundId&&rematchProposal&&p.proposalId===rematchProposal.id){if(p.yes!==true){cancelHostRematch(`${peerNicknames.get(peerId)??`玩家 ${team+1}`} 婉拒再戰；全員仍留在原房間。`);return}rematchProposal.votes.add(team);updateRematchProgress();if(rematchProposal&&rematchProposal.votes.size===rematchProposal.electorate.size)startNextRound();return}
    // 26 項：P2P 房主是停戰的權威端。客端提議先由房主在提示中決定；房主開案後客端再投票。
    if(p.type==='ceasefire-propose'&&p.roundId===roundId&&typeof p.proposalId==='string'&&ceasefireAvailable()){
      const durationSeconds=normalizeCeasefireDuration(p.durationSeconds)
      if(game?.isCeasefireActive()){network.send({type:'ceasefire-cancel',proposalId:p.proposalId,roundId,message:'停戰進行中，無法再提議停戰。'},peerId);return}
      if(ceasefireProposal){
        if(ceasefireProposal.proposer===team){
          // 提議者更改秒數：舊案作廢，重新向房主呈案（舊案已通知全員）。
          cancelHostCeasefire(`${peerNicknames.get(peerId)??`玩家 ${team+1}`}${ceasefireFactionSuffix(team)} 把停戰長度改為 ${formatCeasefireDuration(durationSeconds)}，舊提議已撤回。`)
          pendingCeasefireRequest={id:String(p.proposalId),peerId,team,durationSeconds};setCeasefireCopy(`${peerNicknames.get(peerId)??`玩家 ${team+1}`}${ceasefireFactionSuffix(team)} 把停戰長度改為 ${formatCeasefireDuration(durationSeconds)}。接受後仍須所有真人席位同意，全員同意才生效；約 30 秒無人回覆提議自動取消。`,true);return
        }
        network.send({type:'ceasefire-cancel',proposalId:p.proposalId,roundId,message:'已有停戰提議進行中，請稍後再提。'},peerId);return
      }
      if(pendingCeasefireRequest){network.send({type:'ceasefire-cancel',proposalId:p.proposalId,roundId,message:'房主正在處理另一則停戰提議，請稍後再提。'},peerId);return}
      pendingCeasefireRequest={id:String(p.proposalId),peerId,team,durationSeconds};setCeasefireCopy(`${peerNicknames.get(peerId)??`玩家 ${team+1}`}${ceasefireFactionSuffix(team)} 提議停戰 ${formatCeasefireDuration(durationSeconds)}。接受後仍須所有真人席位同意，全員同意才生效；約 30 秒無人回覆提議自動取消，期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天。`,true);return
    }
    if(p.type==='ceasefire-vote'&&p.roundId===roundId&&ceasefireProposal&&p.proposalId===ceasefireProposal.id){const result=voteCeasefire(ceasefireProposal,team,p.yes===true);if(result.status==='declined'){cancelHostCeasefire(result.message);return}if(result.status==='unanimous'){activateHostCeasefire();return}updateCeasefireProgress();return}
    if(p.type==='ceasefire-withdraw'&&p.roundId===roundId&&typeof p.proposalId==='string'){
      if(pendingCeasefireRequest?.id===p.proposalId&&pendingCeasefireRequest.peerId===peerId){pendingCeasefireRequest=null;ceasefirePrompt.classList.add('hidden');toast('對方已撤回停戰提議；戰局繼續。');return}
      if(ceasefireProposal&&ceasefireProposal.id===p.proposalId&&ceasefireProposal.proposer===team){cancelHostCeasefire('提議者撤回停戰提議；戰局繼續。');return}
      return
    }
    if(p.type==='request-resume'&&p.roundId===roundId&&started&&game){if(!battleHolding)requestBattleResume();else sendPeerCheckpoint(peerId,'start',true);return}
    if(p.type==='battle-ready'&&p.roundId===roundId&&battleHolding&&p.gateId===battleGateId){battleReadyPeers.delete(peerId);releaseReadyBattle();return}
    if(p.type==='chat'&&typeof p.text==='string'){hostReceiveChat(peerId,team,p);return}
    if(p.type==='chat-error'&&typeof p.messageId==='string'&&typeof p.message==='string'){rejectChatMessage(p.messageId,p.message);return}
    // v1.813（A-22）：訪客入房後的洽談狀態（尚未接受應戰），房主名單據此標示。
    if(p.type==='conversation'&&typeof p.active==='boolean'){peerConversation.set(peerId,p.active===true);broadcastPeerLobby();return}
    if(p.type==='chat-ack'){hostReceiveChatAck(peerId,p);return}
    if(p.type==='snapshot-hash'&&started&&game&&p.roundId===roundId&&Number.isInteger(p.tick)&&Number(p.tick)>=0&&typeof p.hash==='string'&&/^[a-f0-9]{8,128}$/i.test(p.hash)){const remoteHash=p.hash,now=performance.now(),lastReport=peerSnapshotHashReportAt.get(peerId)??-Infinity;if(now-lastReport<4000)return;peerSnapshotHashReportAt.set(peerId,now);const tick=Number(p.tick),expected=peerSnapshotHashHistory.get(peerId)?.get(tick),expectedHashes=expected?[...expected]:[],matched=expectedHashes.some(hash=>hash.toLowerCase()===remoteHash.toLowerCase());if(!matched){const report={source:'p2p-host',seat:team,tick,reason:expected?'peer-hash-mismatch':'hash-window-miss',expected:expectedHashes.map(hash=>hash.slice(0,16)),actual:remoteHash.slice(0,16)};console.warn('[snapshot-integrity]',JSON.stringify(report));status(`席位 ${team+1} 快照雜湊${expected?'不一致':'超出比對範圍'}（tick ${tick}）；已補送完整快照。`);peerResyncPending.add(peerId);sendPeerCheckpoint(peerId,'snapshot',true)}return}
    if(p.type==='hello'){
      if(p.protocolVersion!==GAME_PROTOCOL_VERSION){const reason='房間遊戲版本不相容；請重新整理後再加入。';peerProtocolVersions.delete(peerId);network.rejectPeer(peerId,reason);status(`已拒絕 ${peerId}：遊戲版本不相容。`);return}
      peerProtocolVersions.set(peerId,GAME_PROTOCOL_VERSION)
      if(typeof p.faction!=='string'||!(p.faction in FACTIONS))return
      peerFactions.set(peerId,p.faction as Faction);if(typeof p.nickname==='string')peerNicknames.set(peerId,p.nickname.trim().slice(0,16)||`玩家 ${team+1}`);if(matchmakingAiGame&&started&&game){showChallengePrompt(peerId);return}game?.setFaction(team,p.faction as Faction);if(started&&game){game.setPlayerName(team,peerNicknames.get(peerId)??`玩家 ${team+1}`);if(network.role==='host'&&!network.authoritative&&game.tick===0)game.enableReplayRecording();sendPeerCheckpoint(peerId,'start',true);return}peerReady.set(peerId,false);broadcastPeerLobby();return
    }
    if(p.type==='resync'&&started&&game){if(peerProtocolVersions.get(peerId)!==GAME_PROTOCOL_VERSION)return;const tick=Number.isInteger(p.tick)?Number(p.tick):null,hash=typeof p.hash==='string'?p.hash.slice(0,16):'未知',reason=typeof p.reason==='string'?p.reason.slice(0,48):'client-resync';status(`席位 ${team+1} 回報快照分歧：${reason}、tick ${tick??'未知'}、hash ${hash}；已補送完整快照。`);peerResyncPending.add(peerId);sendPeerCheckpoint(peerId,'snapshot',true);return}
    if(p.type==='ready'&&!started&&typeof p.ready==='boolean'){peerReady.set(peerId,p.ready);broadcastPeerLobby();return}
    if(p.type==='action'&&(p.roundId??0)===roundId&&started&&game&&!battleHolding&&p.action&&typeof p.action==='object'){
      const cachedAction=guestActionDedup.check(peerId,typeof p.requestId==='string'?p.requestId:'',roundId);if(cachedAction){network.send({type:'action-result',requestId:typeof p.requestId==='string'?p.requestId:'',roundId,ok:cachedAction.ok,message:cachedAction.message},peerId);return}
      const a=p.action as Record<string,unknown>
      let ok=false
      let reason='操作未成功：請檢查資源、人口、時代、建築與建造範圍。'
      if(a.kind==='command'&&Number.isFinite(a.x)&&Number.isFinite(a.y)&&Array.isArray(a.ids)&&a.ids.length<=200){const ids=a.ids.filter(Number.isInteger) as number[];const mode=a.mode==='attack-move'?'attack-move':a.mode==='patrol'?'patrol':a.mode==='guard'?'guard':a.mode==='rally'?'rally':a.mode==='behavior-attack'?'behavior-attack':a.mode==='behavior-defense'?'behavior-defense':a.mode==='demolish'?'demolish':a.mode==='takeoff'?'takeoff':a.mode==='nuclear-strike'?'nuclear-strike':'move';if(mode==='demolish'&&game.isCeasefireActive()){ok=false;reason='停戰期間不能拆除建築。'}else if(mode==='rally'){const eventStart=game.events.length;ok=game.command(Number(a.x),Number(a.y),team,ids,'rally');reason=game.events.slice(eventStart).find(event=>event.type==='warning'&&event.team===team)?.message??'集合點設定失敗：請選取己方生產建築。'}else if(game.units.some(unit=>ids.includes(unit.id)&&unit.team===team&&!unit.buildingId)){const eventStart=game.events.length;ok=game.command(Number(a.x),Number(a.y),team,ids,mode);reason=game.events.slice(eventStart).find(event=>event.type==='warning'&&event.team===team)?.message??'行為模式或命令未能套用。'}else if(game.units.some(unit=>ids.includes(unit.id)&&unit.team===team&&unit.buildingId))reason='拓荒者正在施工，建築完成後才能下達其他命令。';else reason='沒有可下令的己方部隊：請先選取單位。'}
      else if(a.kind==='train'&&typeof a.unit==='string'&&a.unit in UNIT){const producerId=Number.isInteger(a.producerId)?Number(a.producerId):undefined;reason=game.trainFailureReason(a.unit as UnitType,team,producerId);ok=game.train(a.unit as UnitType,team,producerId)}
      else if(a.kind==='cancel-training'&&Number.isInteger(a.producerId)&&Number.isInteger(a.queueIndex)){ok=game.cancelTraining(Number(a.producerId),Number(a.queueIndex),team);reason='找不到這個己方訓練項目。'}
      else if(a.kind==='shelter'&&Number.isInteger(a.buildingId)&&Array.isArray(a.ids)&&a.ids.length<=8&&typeof a.enter==='boolean'){ok=a.enter?game.shelterWorkers(Number(a.buildingId),a.ids.filter(Number.isInteger) as number[],team):game.evacuateShelter(Number(a.buildingId),team);reason='防空洞操作失敗：請確認是己方防空洞、容量未滿且選取了工人。'}
      else if(a.kind==='advance'){reason=game.advanceFailureReason(team);ok=game.advance(team)}
      else if(a.kind==='research'&&typeof a.tech==='string'&&a.tech in TECHNOLOGIES){reason=game.researchFailureReason(a.tech as TechId,team);ok=game.research(a.tech as TechId,team)}
      else if(a.kind==='cancel-research'){ok=game.cancelResearch(team);reason='目前沒有進行中的研究。'}
      else if(a.kind==='trade'&&['food-metal','wood-energy','metal-food','metal-wood','food-wood'].includes(String(a.deal))){reason=game.tradeFailureReason(a.deal as TradeDeal,team);ok=game.trade(a.deal as TradeDeal,team)}
      else if(a.kind==='manufacture-nuclear-bomb'){reason=game.nuclearBombFailureReason(team);ok=game.manufactureNuclearBomb(team)}
      else if(a.kind==='cancel-nuclear-bomb'){ok=game.cancelNuclearBomb(team);reason='目前沒有進行中的核彈製造。'}
      else if(a.kind==='cancel-b2-reload'&&Number.isInteger(a.unitId)){ok=game.cancelB2Reload(Number(a.unitId),team);reason='這架 B-2 目前沒有進行中的補彈。'}
          else if(a.kind==='surrender'){ok=game.surrender(team);reason='目前無法投降。'}
      else if(a.kind==='build'&&typeof a.building==='string'&&a.building in BUILDING&&Number.isFinite(a.x)&&Number.isFinite(a.y)&&Array.isArray(a.ids)){reason=game.buildFailureReason(a.building as BuildingType,Number(a.x),Number(a.y),team,a.ids.filter(Number.isInteger) as number[]);ok=game.build(a.building as BuildingType,Number(a.x),Number(a.y),team,a.ids.filter(Number.isInteger) as number[])}
      else if(a.kind==='cancel-construction'&&Number.isInteger(a.buildingId)){ok=game.cancelConstruction(Number(a.buildingId),team);reason='只能取消尚未完工的己方建築。'}
      // 26 項：投降者不再是「仍在局內」的選民，進行中的停戰提議作廢（已生效的停戰不受影響）。
      if(ok&&a.kind==='surrender'&&ceasefireProposal&&ceasefireProposalAfterMemberLeft(ceasefireProposal,team))cancelHostCeasefire('有玩家投降，停戰提議已取消；已生效的停戰不受影響。')
      const commandWarning=ok&&a.kind==='command'&&Number.isFinite(a.x)&&Number.isFinite(a.y)&&Array.isArray(a.ids)?game.commandAirAttackWarning(Number(a.x),Number(a.y),team,a.ids.filter(Number.isInteger) as number[]):undefined
      const actionResult={ok,message:commandWarning??(ok?actionSuccessMessage(a):reason)};guestActionDedup.remember(peerId,typeof p.requestId==='string'?p.requestId:'',roundId,actionResult);network.send({type:'action-result',requestId:typeof p.requestId==='string'?p.requestId:'',roundId,ok:actionResult.ok,message:actionResult.message},peerId);sendHandoffCheckpoint(Date.now(),'guest-action')
      sendPeerCheckpoint(peerId,'snapshot',true)
    }
  }else if(p.type==='rematch-proposal'&&p.roundId===roundId&&typeof p.proposalId==='string'&&rematchAvailable()){const accepted=Array.isArray(p.acceptedTeams)&&p.acceptedTeams.includes(playerTeam),acceptedCount=Array.isArray(p.acceptedTeams)?p.acceptedTeams.length:1;pendingGuestRematchId=accepted?'accepted:'+p.proposalId:'proposal:'+p.proposalId;const acceptedTeams=Array.isArray(p.acceptedTeams)?p.acceptedTeams.filter((team):team is number=>Number.isInteger(team)):[];const electorate=lobbyPlayers.filter(player=>player.connected).map(player=>player.team).sort((a,b)=>a-b);const voteText=electorate.length>1?ceasefireVoteSummary(acceptedTeams,electorate):`已同意 ${acceptedCount}/${Number(p.total)||2}`;if(accepted){rematchPrompt.classList.add('hidden');document.getElementById('result-copy')!.textContent=`等待再戰確認：${voteText}。全員同意才開新局，約 30 秒無人回覆提議自動取消，可重新提議。`}else setRematchCopy(`${ceasefireTeamLabel(0)}（房主）提議與原班人馬再戰（${voteText}）。同意後仍須所有真人席位同意，才會在原房間整備全新戰局；約 30 秒無人回覆提議自動取消。`,true);syncAgainButton()}
  else if(p.type==='rematch-progress'&&p.roundId===roundId&&(pendingGuestRematchId.startsWith('proposal:')||pendingGuestRematchId.startsWith('accepted:'))&&pendingGuestRematchId.split(':').slice(1).join(':')===p.proposalId){const votesDone=Number(p.votes)||0,votesTotal=Number(p.total)||2;const copy=`等待再戰確認 ${votesDone}/${votesTotal}${votesTotal>votesDone?`，還差 ${votesTotal-votesDone} 人同意`:''}；全員同意才開新局，約 30 秒無人回覆提議自動取消，可重新提議。`;document.getElementById('result-copy')!.textContent=copy;document.getElementById('rematch-copy')!.textContent=copy}
  else if(p.type==='rematch-cancel'&&p.roundId===roundId&&((typeof p.requestId==='string'&&p.requestId===pendingGuestRematchId)||(typeof p.proposalId==='string'&&(pendingGuestRematchId===`proposal:${p.proposalId}`||pendingGuestRematchId===`accepted:${p.proposalId}`)))){const message=String(p.message||'再戰提議已取消；你仍留在原房間。');clearRematch();document.getElementById('result-copy')!.textContent=message}
  // 26 項：P2P 客端收到房主的停戰提議／進度／取消／生效通知。
  else if(handleCeasefirePacket(p)){}
  else if(p.type==='battle-go'&&(p.roundId??0)===roundId&&typeof p.gateId==='string'){countDownBattle(p.gateId)}
  else if(p.type==='host-paused'&&(p.roundId??0)===roundId&&typeof p.gateId==='string'){window.clearInterval(battleCountdown);battleGateId=p.gateId;showBattleGate('房主暫離，戰局已暫停；等待房主返回後一起恢復。')}
  else if(p.type==='host-left'&&(p.roundId??0)===roundId){handoffTrace('host-left-without-promotion',{roundId,tick:game?.tick,leaderEpoch:hostLeaderEpoch,details:{hasPendingCheckpoint:Boolean(pendingHandoff)}});setConnectionState('room-ended','房主已離開，本局已中止。可返回主畫面，或另開 AI 戰局；不會把中斷算作你的戰敗。')}
  else if(p.type==='matchmaking-wait'&&network.role==='guest'){updateJoinRequest('挑戰已送出，房主正在決定是否結束 AI 戰局；請等待回應。');status('挑戰已送出，房主正在決定是否應戰。')}
  else if(p.type==='battle-audio'&&network.role==='guest'&&(p.roundId??0)===roundId)playReplicatedBattleAudio(p.events??p.event)
  else if(p.type==='lobby'&&!started&&Array.isArray(p.players)){lobbyPlayers=p.players as V2LobbyPlayer[];if(p.mode==='2v2'||p.mode==='3v3'||p.mode==='4v4'||p.mode==='ffa')teamMode=p.mode;if(typeof p.nuclearEraEnabled==='boolean'){nuclearEraEnabled=p.nuclearEraEnabled;nuclearEraToggle.checked=nuclearEraEnabled;updateNuclearEraHelp(nuclearEraEnabled);refreshOpeningChoice()}const own=lobbyPlayers.find(player=>player.team===network.team);if(own)localReady=own.ready;renderLobbyControls()}
  else if(p.type==='chat'&&typeof p.text==='string')receiveChat(p)
  else if(p.type==='chat-error'&&typeof p.messageId==='string'&&typeof p.message==='string')rejectChatMessage(p.messageId,p.message)
  else if(p.type==='chat-status'&&typeof p.messageId==='string'&&Number.isInteger(p.delivered)&&Number.isInteger(p.total))setChatDeliveryStatus(p.messageId,Number(p.delivered),Number(p.total),p.complete===true)
  else if(p.type==='chat-ack')receiveAuthorityChatAck(p)
  else if(p.type==='start'&&p.state){void receiveStartCheckpoint(p.state as GameCheckpoint,`多人戰局進行中 · 席位 ${network.team+1}`,typeof p.gateId==='string'?p.gateId:undefined,Number.isInteger(p.roundId)?Number(p.roundId):0)}
  else if(p.type==='action-result'&&(p.roundId??0)===roundId){finishAction(String(p.requestId??''),p.ok===true,String(p.message??''))}
  else if(p.type==='snapshot'&&(p.roundId??0)===roundId&&p.state&&game){const selected=[...game.selected],cp=p.state as GameCheckpoint,acceptable=snapshotGuard.canAccept(roundId,cp.state.tick);if(acceptable&&game.restoreCheckpoint(cp)){snapshotGuard.commit(roundId,cp.state.tick);noteHostSnapshot();authorityCheckpoint=cp;game.selected=new Set(selected.filter(id=>game!.units.some(u=>u.id===id)||game!.buildings.some(b=>b.id===id)));updateHud();reportGuestSnapshotHash();submitGuestPublicMatchAttestation()}else if(acceptable)requestCheckpointResync('full-checkpoint-rejected',cp.state.tick,cp.hash)}
  else if(p.type==='snapshot-delta'&&(p.roundId??0)===roundId&&p.delta&&game){const delta=p.delta as GameCheckpointDelta,next=authorityCheckpoint&&applyCheckpointDelta(authorityCheckpoint,delta),tick=Number(delta.fields?.tick??game.tick);if(!next){requestCheckpointResync('delta-reconstruction-rejected',tick,delta.hash);return}const selected=[...game.selected],acceptable=snapshotGuard.canAccept(roundId,next.state.tick);if(acceptable&&game.restoreCheckpoint(next)){snapshotGuard.commit(roundId,next.state.tick);noteHostSnapshot();authorityCheckpoint=next;game.selected=new Set(selected.filter(id=>game!.units.some(u=>u.id===id)||game!.buildings.some(b=>b.id===id)));updateHud();reportGuestSnapshotHash();submitGuestPublicMatchAttestation()}else if(acceptable)requestCheckpointResync('delta-checkpoint-rejected',next.state.tick,next.hash)}
}
document.getElementById('play')!.addEventListener('click',start)
document.getElementById('play-ai-while-waiting')!.addEventListener('click',()=>void startAiWhileWaiting())
document.getElementById('matchmaking-toggle')!.addEventListener('click',()=>void toggleMatchmaking())
document.getElementById('accept-challenge')!.addEventListener('click',acceptChallenge)
document.getElementById('decline-challenge')!.addEventListener('click',declineChallenge)
const roomCodeInput=document.getElementById('room-code') as HTMLInputElement
roomCodeInput.addEventListener('input',()=>{const raw=roomCodeInput.value,joinMatch=raw.match(/[#?&]join=([A-Za-z0-9]{6})/),clean=(joinMatch?joinMatch[1]:raw.replace(/[^A-Za-z0-9]/g,'')).toUpperCase().slice(0,6);if(roomCodeInput.value!==clean)roomCodeInput.value=clean})
roomCodeInput.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();document.getElementById('join-room')!.click()}})
document.getElementById('join-room-open')!.addEventListener('click',()=>{document.getElementById('join-room-panel')!.classList.remove('hidden');document.getElementById('room-code')!.focus();status('請輸入朋友分享的六位房間代碼。')})
document.getElementById('cancel-join-room')!.addEventListener('click',()=>{document.getElementById('join-room-panel')!.classList.add('hidden');status('請選擇「建立真人房間」或「加入真人房間」。')})
document.getElementById('publish-invite')!.addEventListener('click',()=>{const button=document.getElementById('publish-invite') as HTMLButtonElement;if(button.disabled)return;const wasPublished=button.dataset.published==='true';button.disabled=true;button.textContent=wasPublished?'正在取消公開…':'正在公開邀請…';button.setAttribute('aria-busy','true');syncRoomActionInfo();if(!wasPublished){const displayName=resolveInviteDisplayName(nicknameInput.value,(document.getElementById('invite-nickname') as HTMLInputElement).value);if(!isIdentifiableName(displayName)){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='公開邀請';const message='公開邀戰需要一個能認出你的稱呼：請先填寫稱呼，不能留空，也不能用「玩家」這類預設稱呼。';status(message);toast(message);refreshOpeningChoice();return}const sent=network.publishInvite(displayName);if(!sent){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='公開邀請';toast('邀請設定沒有送出：請確認房間仍開啟且網路連線正常');return}window.setTimeout(()=>{if(!button.disabled)return;button.disabled=false;button.removeAttribute('aria-busy');button.textContent=button.dataset.published==='true'?'取消公開邀請':'公開邀請';syncRoomActionInfo();toast('尚未收到邀請服務回覆；請重新整理邀請清單後再試一次')},5000);return}const sent=network.unpublishInvite();if(!sent){button.disabled=false;button.removeAttribute('aria-busy');button.textContent='取消公開邀請';toast('邀請設定沒有送出：請確認房間仍開啟且網路連線正常');return}window.setTimeout(()=>{if(!button.disabled)return;button.disabled=false;button.removeAttribute('aria-busy');button.textContent=button.dataset.published==='true'?'取消公開邀請':'公開邀請';syncRoomActionInfo();toast('尚未收到邀請服務回覆；請重新整理邀請清單後再試一次')},5000)})
document.getElementById('refresh-invites')!.addEventListener('click',()=>{void refreshPublicInvites();void refreshPublicHistory()});window.addEventListener('offline',()=>toast('網路已中斷；公開邀請與線上對戰暫時無法更新，恢復後會自動重新整理。'));window.addEventListener('online',()=>{toast('網路已恢復，正在更新公開邀請。');void refreshPublicInvites();void refreshPublicHistory()})
function showCopiedFeedback(button:HTMLButtonElement){const original=button.dataset.copyLabel??button.textContent??'';button.dataset.copyLabel=original;button.textContent='已複製 ✓';window.setTimeout(()=>{if(button.textContent==='已複製 ✓')button.textContent=original},1800)} document.getElementById('copy-room-code')!.addEventListener('click',async event=>{const button=event.currentTarget as HTMLButtonElement,code=document.getElementById('room-share-code')!.textContent??'';try{await navigator.clipboard.writeText(code);showCopiedFeedback(button);toast('房間代碼已複製，傳給朋友即可加入。')}catch{const input=document.createElement('textarea');input.value=code;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();const copied=document.execCommand('copy');input.remove();if(copied)showCopiedFeedback(button);toast(copied?'房間代碼已複製，傳給朋友即可加入。':`房間代碼：${code}，可直接選取複製。`)}})
function currentRoomShareUrl(){const url=new URL(location.href);url.search='';url.hash=`join=${encodeURIComponent(document.getElementById('room-share-code')!.textContent??'')}`;return url.toString()}
async function copyRoomShareText(text:string,success:string,button?:HTMLButtonElement){try{await navigator.clipboard.writeText(text);if(button)showCopiedFeedback(button);toast(success);return}catch{const input=document.createElement('textarea');input.value=text;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();const copied=document.execCommand('copy');input.remove();if(copied){if(button)showCopiedFeedback(button);toast(success);return}const manual=document.getElementById('room-share-url-copy') as HTMLInputElement|null;if(manual){manual.focus();manual.select();toast('複製未成功；已選取下方加入連結，請手動複製。')}else toast('複製未成功；請手動複製完整加入連結。')}}
document.getElementById('copy-room-link')!.addEventListener('click',event=>void copyRoomShareText(currentRoomShareUrl(),'加入連結已複製，傳給朋友即可直接填入房號。',event.currentTarget as HTMLButtonElement))
document.getElementById('room-share-url-copy')!.addEventListener('click',event=>{const input=event.currentTarget as HTMLInputElement;input.focus();input.select()})
const roomShareButton=document.getElementById('share-room-link') as HTMLButtonElement
if(typeof navigator.share==='function')roomShareButton.classList.remove('hidden')
roomShareButton.addEventListener('click',async()=>{try{await navigator.share({title:'加入南海爭霸房間',text:`加入房間 ${document.getElementById('room-share-code')!.textContent??''}`,url:currentRoomShareUrl()})}catch(error){if(error instanceof DOMException&&error.name==='AbortError')return;toast('系統分享沒有開啟；可改用「複製加入連結」。')}})
let createRoomPending=false
document.getElementById('create-room')!.addEventListener('click',async()=>{if(createRoomPending)return;createRoomPending=true;const createRoomButton=document.getElementById('create-room') as HTMLButtonElement;createRoomButton.disabled=true;createRoomButton.textContent='正在建立房間…';try{status('正在連接訊號服務並建立房間…');resetChatRoom();clearRematch();roundId=0;hostLeaderEpoch=0;pendingHandoff=null;handoffCandidatePeerId='';lastHandoffCheckpointAt=0;originalHumanSeats.clear();online=true;roomReady=false;localReady=false;playerTeam=0;hostHumans.clear();peerProtocolVersions.clear();peerFactions.clear();peerNicknames.clear();peerReady.clear();peerConversation.clear();document.getElementById('join-room-panel')!.classList.add('hidden');if(authConfigured)await network.createAuthoritative(roomCapacity,chosenMap,teamMode,chosen,nuclearEraEnabled,playerNickname());else await network.create(roomCapacity,(document.getElementById('share-city') as HTMLInputElement).checked,teamMode);if(!network.authoritative&&network.turnConnectionNotice)toast(network.turnConnectionNotice);(document.getElementById('share-city') as HTMLInputElement).disabled=!network.authoritative;roomReady=true;document.getElementById('room-share-code')!.textContent=network.code;document.getElementById('room-share')!.classList.remove('hidden');const roomUrl=currentRoomShareUrl(),roomLink=document.getElementById('room-share-link') as HTMLAnchorElement;roomLink.href=roomUrl;roomLink.textContent=roomUrl;(document.getElementById('room-share-url-copy') as HTMLInputElement).value=roomUrl;try{await QRCode.toCanvas(document.getElementById('room-qr') as HTMLCanvasElement,roomUrl,{width:160,margin:1,color:{dark:'#102029',light:'#fff5dc'}})}catch(error){console.warn('房間 QR Code 產生失敗',error);toast('QR Code 暫時無法產生，仍可複製加入連結。')}if(!network.authoritative)lobbyPlayers=peerLobby();renderLobbyControls();if(wantsPublicInvite){const validated=validateOpeningChoice({nickname:nicknameInput.value,wantsPublicInvite:true});if(validated.ok)document.getElementById('publish-invite')!.click();else{status(validated.message);toast(validated.message)}}}catch(error){online=false;roomReady=false;(document.getElementById('share-city') as HTMLInputElement).disabled=false;const copy=connectionErrorCopy(error);status(copy);toast(copy)}finally{createRoomPending=false;createRoomButton.disabled=false;createRoomButton.textContent='建立真人房間'}})
document.getElementById('join-room')!.addEventListener('click',async()=>{if(joinAttemptPending)return;pendingStart=null;clearRematch();roundId=0;originalHumanSeats.clear();const validatedCode=validateRoomCode((document.getElementById('room-code') as HTMLInputElement).value);if(!validatedCode.ok){updateJoinRequest(validatedCode.message,false);status(validatedCode.message);toast(validatedCode.message);return}const code=validatedCode.code;const attempt=++joinSequence;status('正在連接訊號服務並加入房間…');updateJoinRequest('正在傳送挑戰，請稍候…');try{resetChatRoom();online=true;roomReady=false;localReady=false;if(authConfigured)await network.joinAuthoritative(code,chosen,playerNickname());else await network.join(code,(document.getElementById('share-city') as HTMLInputElement).checked,playerNickname());if(attempt!==joinSequence)return;if(!network.authoritative&&network.turnConnectionNotice)toast(network.turnConnectionNotice);(document.getElementById('share-city') as HTMLInputElement).disabled=!network.authoritative;roomReady=true;updateJoinRequest('挑戰已送出，正在等待房主回應。');playerTeam=network.team as Team;renderLobbyControls();if(preJoinState.phase==='active'&&preJoinState.role==='visitor'){network.closePreJoinChat();endPreJoinLocal('accepted','已加入房間。');hidePreJoinPanel()}
// v1.813（A-22）：入房後仍在洽談（尚未接受應戰）要讓房主在名單上看得出來。
if(publicInviteConversationActive)network.send({type:'conversation',active:true});
if(publicInviteConversationPending){publicInviteConversationPending=false;document.getElementById('chat-panel')!.classList.remove('hidden');chatDock.classList.add('open');document.getElementById('chat-toggle')!.setAttribute('aria-expanded','true');syncChatUnread();(document.getElementById('chat-input') as HTMLInputElement).focus();updateJoinRequest('已進入邀請房間；可以先和房主聊聊，再決定是否應戰。')}status(publicInviteConversationActive?`邀請洽談中 · 席位 ${playerTeam+1} · 尚未接受應戰；聊完可按「接受邀請並準備」或婉拒離開。`:network.authoritative?`已加入房間 ${network.code}，席位 ${playerTeam+1}；等待房主開戰`:`已加入房間 ${network.code}，席位 ${playerTeam+1}；正在建立直連，可先按「準備開戰」`)}catch(error){if(attempt!==joinSequence)return;publicInviteConversationPending=false;publicInviteConversationActive=false;updateJoinRequest('挑戰未送達，請確認房間代碼後再試一次。',false);online=false;roomReady=false;(document.getElementById('share-city') as HTMLInputElement).disabled=false;const message=connectionErrorCopy(error);status(message);toast(message)}})
document.getElementById('reconnect')!.addEventListener('click',async()=>{const code=network.code;if(!code){status('找不到房間代碼，請回到主畫面重新加入');return}if(connectionState==='room-ended'){status('房間已結束，無法重新連線');return}const attempt=++joinSequence;const previousTeam=playerTeam;const button=document.getElementById('reconnect') as HTMLButtonElement;button.disabled=true;status('正在重新連線並取得最新戰局…');clearPendingRoundActions();try{if(network.authoritative)await network.joinAuthoritative(code,chosen,playerNickname());else await network.join(code,(document.getElementById('share-city') as HTMLInputElement).checked,playerNickname());if(attempt!==joinSequence)return;(document.getElementById('share-city') as HTMLInputElement).disabled=!network.authoritative;playerTeam=network.team as Team;online=true;clearConnectionState();if(started&&network.team!==previousTeam)toast('注意：重連後的席位與斷線前不同，請確認戰場狀態。');status(`已重新連線至房間 ${network.code}，正在還原席位 ${playerTeam+1}`)}catch(error){if(attempt!==joinSequence)return;if(classifyRoomError(String(error))==='room-ended')setConnectionState('room-ended',String(error));else{const copy=connectionErrorCopy(error);status('重新連線失敗：'+copy);toast(copy);button.classList.remove('hidden')}}finally{if(attempt===joinSequence)button.disabled=false}})
document.getElementById('again')!.addEventListener('click',()=>{if(!online){start();return}requestRematch()})
document.getElementById('rematch-accept')!.addEventListener('click',acceptRematchPrompt)
document.getElementById('rematch-decline')!.addEventListener('click',declineRematchPrompt)
document.getElementById('ceasefire-accept')!.addEventListener('click',acceptCeasefirePrompt)
document.getElementById('ceasefire-decline')!.addEventListener('click',declineCeasefirePrompt)
void refreshPublicInvites();void refreshPublicHistory();window.setInterval(()=>{if(document.visibilityState==='visible')void refreshPublicInvites()},8_000);window.setInterval(()=>{if(document.visibilityState==='visible')void refreshPublicHistory()},30_000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){void refreshPublicInvites();void refreshPublicHistory()}})
document.getElementById('return-main-menu')!.addEventListener('click',returnToMainMenu)
document.getElementById('intro-sound')!.addEventListener('click',async()=>{try{enableAllAudio();await unlockAudio();const previewed=await audio.previewBattleSounds();if(previewed){const button=document.getElementById('intro-sound')!;button.textContent='音樂與音效已開啟（已試聽）';button.setAttribute('aria-pressed','true')}toast(previewed?`已試聽刀劍、弓箭與馬蹄聲；${audioStateSummary()}`:'音效無法啟動，請檢查瀏覽器設定')}catch{toast('聲音啟動失敗，請確認瀏覽器允許播放聲音')}})
document.getElementById('sound')!.addEventListener('click',async()=>{const button=document.getElementById('sound')!;if(button.getAttribute('data-audio-ready')!=='true'){try{await unlockAudio();toast(audioStateSummary())}catch{toast('聲音啟動失敗，請確認瀏覽器允許播放聲音')}return}const muted=audio.toggleMute();syncAudioSettingsUi();toast(muted?'已整體靜音：背景音樂與戰鬥音效都聽不到（音量與個別開關保留）':audioStateSummary())})
document.getElementById('preview-naval-audio')!.addEventListener('click',async()=>{const button=document.getElementById('preview-naval-audio') as HTMLButtonElement;const blocked=sfxPreviewBlockedReason();if(blocked){toast(blocked);syncAudioSettingsUi();return}button.disabled=true;button.textContent='正在備妥海戰音效…';try{const played=await audio.previewNavalBattle();toast(played?'正在播放海戰音效：開炮後接續命中':'海戰音效檔案尚未備妥，請稍後再試一次')}catch{toast('海戰音效預覽失敗，請重新載入遊戲')}finally{button.disabled=false;button.textContent='試聽海戰音效（開炮與命中）'}})
document.getElementById('battle-info-toggle')!.addEventListener('click',()=>{const button=document.getElementById('battle-info-toggle')!,panel=document.querySelector('.info-panel')!,open=button.getAttribute('aria-expanded')!=='true';button.setAttribute('aria-expanded',String(open));panel.classList.toggle('mobile-info-open',open)})
document.getElementById('battle-log-toggle')!.addEventListener('click',()=>{const button=document.getElementById('battle-log-toggle')!,log=document.getElementById('battle-message-log')!,open=button.getAttribute('aria-expanded')!=='true';button.setAttribute('aria-expanded',String(open));log.classList.toggle('hidden',!open);if(open){battleLogUnread=0;renderBattleLog();log.scrollTop=0}syncBattleLogButton()})
document.getElementById('clear-selection')!.addEventListener('click',()=>{if(!game||!game.selected.size)return;game.selected.clear();lastTouchTap=null;patrolCommandPending=false;guardCommandPending=false;updateHud();toast('已取消選取；不會下達移動命令')})
document.getElementById('b2-takeoff')!.addEventListener('click',()=>{if(!game)return;const unit=game.units.find(value=>value.team===playerTeam&&value.type==='b2'&&value.airParked&&game!.selected.has(value.id));if(!unit)return;if(online&&(network.role==='guest'||network.authoritative)){act({kind:'command',x:unit.x,y:unit.y,ids:[unit.id],mode:'takeoff'});updateHud();return}const ok=game.command(unit.x,unit.y,playerTeam,[unit.id],'takeoff');toast(ok?'B-2 已起飛；請再按「核打擊」指定地點':'B-2 起飛命令未能下達');updateHud()})
document.getElementById('b2-nuclear-target')!.addEventListener('click',()=>{if(!game)return;nuclearStrikePending=!nuclearStrikePending;document.getElementById('b2-nuclear-target')!.setAttribute('aria-pressed',String(nuclearStrikePending));updateHud();toast(nuclearStrikePending?touchControls?'核打擊模式已開啟：點地面指定爆心':'核打擊模式已開啟：左鍵指定爆心；右鍵仍是飛行航點；按按鈕或 Esc 取消':'已取消核打擊模式')})
const musicSliders=[document.getElementById('music-volume'),document.getElementById('intro-music-volume')].filter((value):value is HTMLInputElement=>value instanceof HTMLInputElement)
const sfxSliders=[document.getElementById('sfx-volume'),document.getElementById('intro-sfx-volume')].filter((value):value is HTMLInputElement=>value instanceof HTMLInputElement)
const musicLevels=[document.getElementById('music-volume-value'),document.getElementById('intro-music-volume-value')].filter((value):value is HTMLOutputElement=>value instanceof HTMLOutputElement)
const sfxLevels=[document.getElementById('sfx-volume-value'),document.getElementById('intro-sfx-volume-value')].filter((value):value is HTMLOutputElement=>value instanceof HTMLOutputElement)
const cameraSettings=document.createElement('section');cameraSettings.className='audio-settings camera-speed-settings';cameraSettings.setAttribute('aria-label','相機移動速度設定')
const cameraLabel=document.createElement('label'),cameraValue=document.createElement('output'),cameraSlider=document.createElement('input')
cameraLabel.htmlFor='camera-speed';cameraLabel.append('鍵盤／邊緣平移速度 ',cameraValue);cameraSlider.id='camera-speed';cameraSlider.type='range';cameraSlider.min='200';cameraSlider.max='1200';cameraSlider.step='10';cameraSlider.setAttribute('aria-label','鍵盤與畫面邊緣相機平移速度');cameraSettings.append(cameraLabel,cameraSlider)
const cameraKeysLabel=document.createElement('label'),cameraKeys=document.createElement('select');cameraKeys.id='camera-key-preset';cameraKeysLabel.htmlFor=cameraKeys.id;cameraKeysLabel.textContent='相機移動按鍵 ';cameraKeys.setAttribute('aria-label','相機移動按鍵配置');cameraKeys.add(new Option('QWSD（預設）','qwsd'));cameraKeys.add(new Option('IJKL','ijkl'));cameraSettings.append(cameraKeysLabel,cameraKeys)
const hudScaleLabel=document.createElement('label'),hudScaleValue=document.createElement('output'),hudScaleSlider=document.createElement('input');hudScaleLabel.htmlFor='hud-scale';hudScaleLabel.append('戰場介面大小 ',hudScaleValue);hudScaleSlider.id='hud-scale';hudScaleSlider.type='range';hudScaleSlider.min='85';hudScaleSlider.max='125';hudScaleSlider.step='5';hudScaleSlider.setAttribute('aria-label','戰場介面大小，85% 至 125%');cameraSettings.append(hudScaleLabel,hudScaleSlider)
document.getElementById('preview-naval-audio')!.before(cameraSettings)
try{const savedCameraSpeed=Number(localStorage.getItem('nanhai-camera-speed-v1')),savedCameraKeys=localStorage.getItem('nanhai-camera-keys-v1'),savedHudScale=Number(localStorage.getItem('nanhai-hud-scale-v1'));if(Number.isFinite(savedCameraSpeed)&&savedCameraSpeed>=200&&savedCameraSpeed<=1200)cameraMoveSpeed=savedCameraSpeed;if(savedCameraKeys==='ijkl')cameraKeyPreset=savedCameraKeys;if(Number.isFinite(savedHudScale)&&savedHudScale>=85&&savedHudScale<=125)hudScale=savedHudScale}catch{}
cameraSlider.value=String(cameraMoveSpeed);cameraValue.textContent=`${cameraMoveSpeed} 單位／秒`
cameraKeys.value=cameraKeyPreset
hudScaleSlider.value=String(hudScale);hudScaleValue.textContent=`${hudScale}%`;document.documentElement.style.setProperty('--hud-scale',String(hudScale/100))
cameraSlider.addEventListener('input',()=>{cameraMoveSpeed=Number(cameraSlider.value);cameraValue.textContent=`${cameraMoveSpeed} 單位／秒`;try{localStorage.setItem('nanhai-camera-speed-v1',String(cameraMoveSpeed))}catch{}})
cameraKeys.addEventListener('change',()=>{cameraKeyPreset=cameraKeys.value==='ijkl'?'ijkl':'qwsd';try{localStorage.setItem('nanhai-camera-keys-v1',cameraKeyPreset)}catch{}})
hudScaleSlider.addEventListener('input',()=>{hudScale=Number(hudScaleSlider.value);hudScaleValue.textContent=`${hudScale}%`;document.documentElement.style.setProperty('--hud-scale',String(hudScale/100));try{localStorage.setItem('nanhai-hud-scale-v1',String(hudScale))}catch{}})
const musicToggles=[document.getElementById('intro-music-enabled') as HTMLInputElement]
const sfxToggles=[document.getElementById('intro-sfx-enabled') as HTMLInputElement]
// 第 73 輪：聲音設定資訊正確化（只改 main.ts，不新增按鈕）
// 原本上方按鈕一律寫「聲音開」，音樂或音效個別關閉、音量 0% 也照寫；
// 選單滑桿在個別關閉／整體靜音時拖了沒聲音也不寫原因；試聽海戰在
// 靜音時誤報檔案未備妥、音效關閉時誤報正在播放。以下依實際設定同步
// 按鈕文字、滑桿旁讀值與停留／朗讀說明，全部本機顯示文字。
function audioChannelState(name:string,enabled:boolean,volume:number){
  const percent=Math.round(volume*100)
  if(audio.muted)return{audible:false,percent,note:'整體靜音中',summary:`${name}聽不到（整體靜音中，音量 ${percent}%）`}
  if(!enabled)return{audible:false,percent,note:'已個別關閉',summary:`${name}已個別關閉（音量 ${percent}%）`}
  if(percent<=0)return{audible:false,percent,note:'音量 0%，聽不到',summary:`${name}音量 0%，聽不到`}
  return{audible:true,percent,note:'',summary:`${name}已開啟（音量 ${percent}%）`}
}
function audioChannels(){return{music:audioChannelState('背景音樂',audio.enabled.music,audio.volumes.music),sfx:audioChannelState('戰鬥音效',audio.enabled.sfx,audio.volumes.sfx)}}
function audioStateSummary(){const channels=audioChannels();return`聲音設定：${channels.music.summary}；${channels.sfx.summary}。只影響這部裝置`}
function sfxPreviewBlockedReason(){
  if(audio.muted)return'目前整體靜音，試聽也聽不到：請先按上方「聲音關」解除整體靜音'
  if(!audio.enabled.sfx)return'戰鬥音效已在主畫面個別關閉，試聽聽不到：請回主畫面開啟「戰鬥音效」'
  if(audio.volumes.sfx<=0)return'音效音量是 0%，試聽聽不到：請先把上方「戰鬥音效」音量調高'
  return''
}
function syncAudioSettingsUi(){
  const channels=audioChannels()
  for(const toggle of musicToggles){toggle.checked=audio.enabled.music;toggle.title=`背景音樂目前${audio.enabled.music?'已開啟':'已個別關閉'}（音量 ${channels.music.percent}%${audio.muted?'，但整體靜音中':''}）；只影響這部裝置，選擇會記住`;toggle.setAttribute('aria-label',toggle.title)}
  for(const toggle of sfxToggles){toggle.checked=audio.enabled.sfx;toggle.title=`戰鬥音效目前${audio.enabled.sfx?'已開啟':'已個別關閉'}（音量 ${channels.sfx.percent}%${audio.muted?'，但整體靜音中':''}）；只影響這部裝置，選擇會記住`;toggle.setAttribute('aria-label',toggle.title)}
  for(const slider of musicSliders){slider.value=String(channels.music.percent);slider.title=`背景音樂音量目前 ${channels.music.percent}%${channels.music.note?`（${channels.music.note}，調高也聽不到）`:''}；點兩下還原預設值 8%`;slider.setAttribute('aria-label',slider.title)}
  for(const slider of sfxSliders){slider.value=String(channels.sfx.percent);slider.title=`戰鬥音效音量目前 ${channels.sfx.percent}%${channels.sfx.note?`（${channels.sfx.note}，調高也聽不到）`:''}；點兩下還原預設值 100%`;slider.setAttribute('aria-label',slider.title)}
  for(const level of musicLevels)level.textContent=channels.music.note?`${channels.music.percent}%（${channels.music.note}）`:`${channels.music.percent}%`
  for(const level of sfxLevels)level.textContent=channels.sfx.note?`${channels.sfx.percent}%（${channels.sfx.note}）`:`${channels.sfx.percent}%`
  const audibleCount=Number(channels.music.audible)+Number(channels.sfx.audible)
  const soundButton=document.getElementById('sound')
  if(soundButton&&soundButton.getAttribute('data-audio-ready')==='true'){
    soundButton.textContent=audio.muted||audibleCount===0?'聲音關':audibleCount===1?'部分聲音':'聲音開'
    soundButton.title=`${audioStateSummary()}。${audio.muted?'按一下解除整體靜音':'按一下整體靜音（保留音量與個別開關）'}`
    soundButton.setAttribute('aria-label',soundButton.title)
    soundButton.setAttribute('aria-pressed',String(!audio.muted&&audibleCount>0))
  }
  const introButton=document.getElementById('intro-sound')
  if(introButton){
    if(introButton.getAttribute('aria-pressed')==='true'||document.getElementById('sound')?.getAttribute('data-audio-ready')==='true'){
      introButton.textContent=audibleCount===2?'音樂與音效已啟用':audibleCount===1?'部分聲音已啟用（另一項聽不到）':'聲音目前聽不到'
      introButton.setAttribute('aria-pressed',String(audibleCount>0))
    }
    introButton.title=`${audioStateSummary()}。按一下會開啟音樂與音效並試聽刀劍、弓箭與馬蹄聲`
    introButton.setAttribute('aria-label',introButton.title)
  }
  const previewButton=document.getElementById('preview-naval-audio') as HTMLButtonElement|null
  if(previewButton){const blocked=sfxPreviewBlockedReason();previewButton.title=blocked||`試聽海戰音效：開炮後接續命中（目前音效音量 ${channels.sfx.percent}%）`;previewButton.setAttribute('aria-label',previewButton.title)}
}
function showMusicVolume(_value:number){syncAudioSettingsUi()}
function showSfxVolume(_value:number){syncAudioSettingsUi()}
function showAudioEnabled(){syncAudioSettingsUi()}
function enableAllAudio(){if(audio.muted)audio.toggleMute();audio.setMusicEnabled(true);audio.setSfxEnabled(true);if(audio.volumes.music<=0)audio.setMusicVolume(.08);if(audio.volumes.sfx<=0)audio.setSfxVolume(1);syncAudioSettingsUi()}
const pauseHelp73=document.querySelector('#pause .pause-card p')
if(pauseHelp73&&!pauseHelp73.textContent?.includes('聲音設定資訊'))pauseHelp73.append(' 聲音設定資訊：上方「聲音開／關」是整體靜音開關，只開一項時顯示「部分聲音」；背景音樂與戰鬥音效可在主畫面分別開關，個別關閉或音量 0% 時調滑桿也聽不到，滑桿旁會寫明原因。')
const pauseHelp74=document.querySelector('#pause .pause-card p')
if(pauseHelp74&&!pauseHelp74.textContent?.includes('斷線等待資訊'))pauseHelp74.append(' 斷線等待資訊：多人戰局暫停等待時，畫面標題會依狀態寫「戰局已暫停／重連逾時／房間已結束」，下方寫已等待秒數與席位保留剩餘秒數（逾時空席由 AI 接手）；「結束本局」按下後會先確認，不會誤按就離開。')
const pauseHelp76=document.querySelector('#pause .pause-card p')
if(pauseHelp76&&!pauseHelp76.textContent?.includes('網路連線品質資訊'))pauseHelp76.append(' 網路連線品質資訊：上方延遲徽章會寫對象（伺服器／房主／戰友暱稱與席位）、毫秒與順暢／普通／延遲偏高（門檻與房間名冊相同），房主多人時顯示最慢的一位；超過 7 秒沒收到測量回應會改寫「延遲測量中斷」，不會留舊數字誤導。')
showMusicVolume(Math.round(audio.volumes.music*100));showSfxVolume(Math.round(audio.volumes.sfx*100));showAudioEnabled()
for(const slider of musicSliders)slider.addEventListener('input',()=>{const value=Number(slider.value);audio.setMusicVolume(value/100);showMusicVolume(value)})
for(const slider of sfxSliders)slider.addEventListener('input',()=>{const value=Number(slider.value);audio.setSfxVolume(value/100);showSfxVolume(value)})
for(const toggle of musicToggles)toggle.addEventListener('change',()=>{audio.setMusicEnabled(toggle.checked);syncAudioSettingsUi();toast(audioStateSummary());if(toggle.checked)void unlockAudio().catch(error=>console.warn('Audio could not unlock after enabling music',error))})
for(const toggle of sfxToggles)toggle.addEventListener('change',()=>{audio.setSfxEnabled(toggle.checked);syncAudioSettingsUi();toast(audioStateSummary());if(toggle.checked)void unlockAudio().catch(error=>console.warn('Audio could not unlock after enabling effects',error))})
document.getElementById('fullscreen')!.addEventListener('click',()=>{const root=document.getElementById('game-root')!;if(document.fullscreenElement)void document.exitFullscreen().catch(()=>toast('無法離開全螢幕，請按 Esc'));else if(document.fullscreenEnabled===false||typeof root.requestFullscreen!=='function')toast('這個瀏覽器或裝置不支援全螢幕；可改用瀏覽器視窗最大化');else root.requestFullscreen().catch(()=>toast('瀏覽器未允許全螢幕'))})
// 第 10 輪：分頁標題依狀態更新、戰鬥中保持螢幕常亮、全螢幕按鈕同步、
// 未捕捉錯誤給白話提示。全部只影響本機畫面，不改平衡與同步格式。
const baseDocumentTitle=document.title||'南海爭霸｜免費即時戰略遊戲'
let wakeLockSentinel:{release():Promise<void>;addEventListener?:(type:string,listener:()=>void)=>void}|null=null,wakeLockRequesting=false,lastRuntimeErrorNoticeAt=0
function battleInProgressForScreen(){return Boolean(started&&game&&!replayMode&&game.winner===null&&!game.draw)}
function syncDocumentTitle(){
  let title=baseDocumentTitle
  if(started&&game){
    if(game.winner!==null||game.draw)title='戰局結束｜南海爭霸'
    else if(paused)title='已暫停｜南海爭霸'
    else title=online&&network.code?`戰鬥中 ${network.code}｜南海爭霸`:'戰鬥中｜南海爭霸'
  }else if(online&&network.code)title=`等待玩家 ${network.code}｜南海爭霸`
  if(document.title!==title)document.title=title
}
async function syncScreenWakeLock(){
  const nav=navigator as Navigator&{wakeLock?:{request(type:'screen'):Promise<{release():Promise<void>;addEventListener?:(type:string,listener:()=>void)=>void}>}}
  if(!nav.wakeLock)return
  const shouldHold=battleInProgressForScreen()&&document.visibilityState==='visible'
  if(shouldHold&&!wakeLockSentinel&&!wakeLockRequesting){
    wakeLockRequesting=true
    try{wakeLockSentinel=await nav.wakeLock.request('screen');wakeLockSentinel.addEventListener?.('release',()=>{wakeLockSentinel=null})}
    catch{wakeLockSentinel=null}
    finally{wakeLockRequesting=false}
  }else if(!shouldHold&&wakeLockSentinel){
    const sentinel=wakeLockSentinel;wakeLockSentinel=null
    try{await sentinel.release()}catch{/* 螢幕常亮已由瀏覽器釋放 */}
  }
}
function syncFullscreenButton(){
  const button=document.getElementById('fullscreen') as HTMLButtonElement|null
  if(!button)return
  const root=document.getElementById('game-root')
  const supported=document.fullscreenEnabled!==false&&typeof root?.requestFullscreen==='function'
  const active=Boolean(document.fullscreenElement)
  button.textContent=active?'離開全螢幕':'全螢幕'
  button.setAttribute('aria-pressed',String(active))
  button.setAttribute('aria-disabled',String(!supported&&!active))
  const label=active?'上方操作按鈕資訊：目前全螢幕，點按離開；也可按 Esc 離開。':supported?'上方操作按鈕資訊：點按進入全螢幕，讓戰場占滿螢幕並避開 Windows 工作列；進入後可按 Esc 或同一顆按鈕離開。':'上方操作按鈕資訊：這個瀏覽器或裝置不支援全螢幕；可改用瀏覽器視窗最大化。'
  button.title=label
  button.setAttribute('aria-label',label)
}
// 第 87 輪：戰場選單投降／返回／離開／重連按鈕資訊正確化（只改 main.ts，不新增按鈕）。
// 原本「投降／返回戰場／結束戰局並返回主畫面／重新連線並還原戰局」只有文字，
// 看不出按下後果：投降送出後無法取消、聯盟投降整隊主城倒下、重播或已分出
// 勝負時投降按了沒反應；房主開選單會暫停全房、訪客開選單戰局照常進行；
// 房主離開會結束房間、訪客離開席位可能由 AI 接手。以下依實際狀態寫明。
function syncPauseMenuExitInfo(){
  const setInfo=(id:string,text:string)=>{const el=document.getElementById(id) as HTMLButtonElement|null;if(el&&el.title!==text){el.title=text;el.setAttribute('aria-label',text)}}
  const decided=Boolean(game&&(game.winner!==null||game.draw))
  const alliance=online&&teamMode!=='ffa'
  setInfo('resume',replayMode?`返回戰場：關閉選單回到重播畫面；重播${replayPlaying?'會繼續播放':'原本暫停中，回到畫面後仍是暫停，按空白鍵或 K 繼續'}。`:matchmakingAiGame?'返回戰場：關閉選單，繼續目前 AI 戰局；公開邀請仍保持開啟，有人應戰會通知你。':online&&network.role==='host'&&!network.authoritative?'返回戰場：關閉選單；你是房主，選單開啟時戰局暫停，返回後全房一起繼續。':online?'返回戰場：關閉選單回到戰場；你開選單時房主的戰局照常進行，不會等你。':tutorialActive?'返回戰場：關閉選單，繼續實戰教學步驟。':decided?'返回戰場：關閉選單，回到已結束的戰場畫面查看結果。':'返回戰場：關閉選單，戰局從暫停處繼續；也可按 Esc 關閉選單。')
  setInfo('surrender',replayMode?'投降：重播中不能投降，這顆按鈕不會改變重播結果；想離開請按「結束戰局並返回主畫面」。':decided?'投降：本局已分出勝負，不需要再投降。':!game||!started?'投降：目前沒有進行中的戰局，不能投降。':alliance?`投降：按下會先確認；送出後無法取消，你所屬聯盟（${teamMode}）的主城會倒下，整隊判負${ceasefireProposal?'，進行中的停戰提議也會取消':''}。`:matchmakingAiGame?'投降：按下會先確認；送出後無法取消，目前 AI 戰局判負結束。':tutorialActive?'投降：按下會先確認；送出後無法取消，練習戰局判負結束。':`投降：按下會先確認；送出後無法取消，你的主城會倒下，本局判負${ceasefireProposal?'，進行中的停戰提議也會取消':''}。`)
  setInfo('leave-match',replayMode?'結束戰局並返回主畫面：結束重播回到主畫面；重播檔不會被刪除，之後可再載入。按下會先確認。':matchmakingAiGame?'結束戰局並返回主畫面：按下會先確認；會結束目前 AI 戰局並取消公開邀請等待，等待中的玩家會被請離，未儲存進度會遺失。':online&&network.role==='host'&&!network.authoritative?`結束戰局並返回主畫面：按下會先確認；你是房主，離開會結束房間 ${network.code||''}，其他玩家也會離開本局，未儲存進度會遺失。`:online?`結束戰局並返回主畫面：按下會先確認；你會離開房間 ${network.code||''}，戰局由其他玩家繼續，想回來需重新加入，席位可能已由 AI 接手。`:tutorialActive?'結束戰局並返回主畫面：按下會先確認；會結束實戰教學回到主畫面，教學進度不會保留。':decided?'結束戰局並返回主畫面：本局已結束，按下會先確認，之後回到主畫面開始新戰局。':'結束戰局並返回主畫面：按下會先確認；未儲存的進度會遺失，想保留請先按「儲存戰局」。')
  const reconnect=document.getElementById('reconnect') as HTMLButtonElement|null
  if(reconnect)setInfo('reconnect',connectionState==='room-ended'?'重新連線並還原戰局：房間已結束，無法重新連線；請返回主畫面重新建立或加入房間。':!network.code?'重新連線並還原戰局：找不到房間代碼，請返回主畫面重新加入房間。':reconnect.disabled?`重新連線並還原戰局：正在用房間代碼 ${network.code} 重新連線，請稍候，不要重複按。`:`重新連線並還原戰局：用房間代碼 ${network.code} 重新加入並嘗試還原席位 ${playerTeam+1}；成功後戰局會同步到最新狀態，席位若已由 AI 接手可能不同。`)
}
function syncMenuButton(){
  const button=document.getElementById('menu-button') as HTMLButtonElement|null
  const pause=document.getElementById('pause')
  if(!button||!pause)return
  const open=!pause.classList.contains('hidden')
  button.setAttribute('aria-haspopup','dialog')
  button.setAttribute('aria-controls','pause')
  button.setAttribute('aria-expanded',String(open))
  const context=replayMode?'重播中可調整聲音、載入其他重播，或結束重播返回主畫面':matchmakingAiGame?'公開邀請等待中的 AI 戰局可調整聲音、儲存戰局、投降，或結束戰局返回主畫面':online?'多人戰局可調整聲音、下載多人戰局重播、重新連線、提議停戰、投降，或結束戰局返回主畫面；開啟選單本身不會送出停戰或投降':tutorialActive?'教學中可調整聲音、儲存或載入戰局，或結束教學返回主畫面':'可調整聲音、儲存或載入戰局、匯出或載入重播、投降，或結束戰局返回主畫面'
  const label=open?`上方操作按鈕資訊：戰場選單已開啟；按 Esc 或選單中的「返回戰場」關閉。${context}。`:`上方操作按鈕資訊：開啟戰場選單；${context}。`
  button.title=label
  button.setAttribute('aria-label',label)
  syncPauseMenuExitInfo()
}
document.addEventListener('fullscreenchange',syncFullscreenButton)
syncFullscreenButton();syncMenuButton()
function notifyRuntimeError(message:unknown){
  if(typeof message==='string'&&message.includes('ResizeObserver'))return
  const now=Date.now()
  if(now-lastRuntimeErrorNoticeAt<15_000)return
  lastRuntimeErrorNoticeAt=now
  toast('遊戲發生錯誤；若畫面卡住，請先儲存戰局，再重新整理頁面。')
}
window.addEventListener('error',event=>notifyRuntimeError(event.message))
window.addEventListener('unhandledrejection',event=>notifyRuntimeError(event.reason instanceof Error?event.reason.message:event.reason))
window.setInterval(()=>{syncDocumentTitle();updateMatchmakingButton();syncMenuButton();void syncScreenWakeLock()},1000)
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){syncDocumentTitle();void syncScreenWakeLock()}})
syncDocumentTitle()

document.getElementById('menu-button')!.addEventListener('click',()=>{paused=true;document.getElementById('pause')!.classList.remove('hidden');syncMenuButton()})
document.getElementById('resume')!.addEventListener('click',()=>{paused=false;document.getElementById('pause')!.classList.add('hidden');syncMenuButton()})
document.getElementById('leave-match')!.addEventListener('click',()=>{if(window.confirm('結束目前戰局並返回主畫面？未儲存的進度會遺失。'))returnToMainMenu()})
// 第 8 輪：誤關分頁警告。戰局進行中或已在房間等待時，關閉/重新整理前先確認，
// 避免房主誤關導致整間房消失、或單人進度直接遺失；戰局結束或重播時不打擾。
window.addEventListener('beforeunload',event=>{const inMatch=started&&game&&!replayMode&&game.winner===null&&!game.draw;const waitingRoom=online&&roomReady&&!started;if(inMatch||waitingRoom){event.preventDefault();event.returnValue=''}})
document.getElementById('surrender')!.addEventListener('click',()=>{if(!game||replayMode)return;if(!window.confirm(online&&teamMode!=='ffa'?'確定要投降嗎？聯盟投降送出後無法取消。':'確定要投降嗎？投降後無法取消。'))return;if(online&&(network.role==='guest'||network.authoritative))act({kind:'surrender'});else game.surrender(playerTeam);if(ceasefireProposal&&ceasefireProposal.electorate.includes(playerTeam))cancelHostCeasefire('你已投降，停戰提議隨之取消。');paused=false;document.getElementById('pause')!.classList.add('hidden');toast(online&&teamMode!=='ffa'?'已提交聯盟投降':'已提交投降')})
const CHECKPOINT_KEY='nanhai-v2-checkpoint-v15'
const LEGACY_CHECKPOINT_KEYS=['nanhai-v2-checkpoint-v14','nanhai-v2-checkpoint-v13','nanhai-v2-checkpoint-v12','nanhai-v2-checkpoint-v11','nanhai-v2-checkpoint-v10','nanhai-v2-checkpoint-v9'] as const
const checkpointActions=document.querySelector('.checkpoint-actions')!
const exportSaveButton=document.createElement('button');exportSaveButton.id='download-checkpoint';exportSaveButton.className='gold-button';exportSaveButton.textContent='下載存檔';checkpointActions.insertBefore(exportSaveButton,document.getElementById('export-replay'))
const importSaveButton=document.createElement('button');importSaveButton.id='upload-checkpoint';importSaveButton.className='gold-button';importSaveButton.textContent='上傳存檔';checkpointActions.insertBefore(importSaveButton,document.getElementById('export-replay'))
const multiplayerReplayButton=document.createElement('button');multiplayerReplayButton.id='download-multiplayer-replay';multiplayerReplayButton.className='gold-button hidden';multiplayerReplayButton.textContent='下載多人戰局重播';document.querySelector('.pause-card')!.insertBefore(multiplayerReplayButton,document.getElementById('reconnect'))
// 26 項：戰場選單的停戰控制（只在多人戰局顯示；單人戰局隱藏）。秒數選項與 ceasefire.ts 的可選秒數一致。
const ceasefireControls=document.createElement('div');ceasefireControls.id='ceasefire-controls';ceasefireControls.className='ceasefire-controls hidden';const ceasefireLabel=document.createElement('label');ceasefireLabel.setAttribute('for','ceasefire-duration');ceasefireLabel.textContent='停戰秒數';const ceasefireDuration=document.createElement('select');ceasefireDuration.id='ceasefire-duration';ceasefireDuration.setAttribute('aria-label','停戰秒數');for(const seconds of CEASEFIRE_DURATIONS){const option=document.createElement('option');option.value=String(seconds);option.textContent=formatCeasefireDuration(seconds);ceasefireDuration.append(option)}ceasefireDuration.value=String(ceasefireDurationSeconds);ceasefireDuration.addEventListener('change',()=>{ceasefireDurationSeconds=normalizeCeasefireDuration(Number(ceasefireDuration.value))});const ceasefireButton=document.createElement('button');ceasefireButton.id='ceasefire-propose';ceasefireButton.className='gold-button';ceasefireButton.type='button';ceasefireButton.textContent='提議停戰';ceasefireButton.addEventListener('click',()=>{proposeCeasefire()});const ceasefireStatus=document.createElement('p');ceasefireStatus.id='ceasefire-status';ceasefireStatus.className='ceasefire-status';ceasefireStatus.setAttribute('role','status');ceasefireControls.append(ceasefireLabel,ceasefireDuration,ceasefireButton,ceasefireStatus);document.querySelector('.pause-card')!.insertBefore(ceasefireControls,document.getElementById('surrender'))
multiplayerReplayButton.addEventListener('click',()=>{
  if(!online||!started||!game){toast('目前沒有可下載的多人戰局重播');return}
  if(network.authoritative){network.send({type:'export-replay',requestId:`replay-${Date.now()}`});toast('正在整理多人戰局重播…');return}
  if(network.role==='guest'){if(p2pReplayRequestId||p2pReplayTransfer){toast('多人重播正在整理或接收，請等待目前這次完成。');return}const requestId=`replay-${Date.now()}`;p2pReplayRequestId=requestId;if(!network.send({type:'export-replay',requestId,roundId})){finishP2PReplayTransfer('無法向房主要求重播檔；請確認連線狀態。');return}multiplayerReplayButton.textContent='等待房主整理重播…';p2pReplayRequestTimeout=window.setTimeout(()=>finishP2PReplayTransfer('房主尚未回傳多人重播，請確認連線後再試。'),60_000);toast('正在由房主整理多人重播…');return}
  if(network.role!=='host'){toast('請由房主下載多人戰局重播');return}
  const replay=game.replayData();if(!replay){toast(game.replayRecordingOverflowed?'重播指令超過儲存上限，這場多人戰局無法下載':'目前無法匯出這場多人重播');return}
  downloadJsonFile(JSON.stringify(replay),'nanhai-multiplayer-replay');toast(`多人戰局重播檔已下載（${describeReplaySave(replay)??describeGameSave(game)}）；結束戰局後可從戰場選單載入播放`)
})
const checkpointFile=document.createElement('input');checkpointFile.id='checkpoint-file';checkpointFile.type='file';checkpointFile.accept='application/json,.json';checkpointFile.className='hidden';checkpointActions.append(checkpointFile)
// 第 66 輪：存檔與重播資訊透明化（不新增按鈕）
// 原本覆蓋存檔、載入存檔、上傳存檔、播放重播的確認訊息都只寫
// 「會取代目前戰局」，看不出存檔是哪一場（哪張地圖、哪個勢力、
// 打到哪個時代、對局多久），按錯就把打了很久的進度蓋掉。本輪
// 把存檔／重播的內容寫進確認訊息、完成提示與戰場選單按鈕的
// title／aria-label（選單開啟時即時更新），載入本機存檔後鏡頭也
// 改為回到自己主城（原本固定跳到地圖某個座標）。全部是本機顯示
// 文字，不下命令、不影響平衡與同步格式；存檔格式不變。
function formatSaveDuration(totalSeconds:number){const seconds=Math.max(0,Math.floor(Number.isFinite(totalSeconds)?totalSeconds:0)),hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),rest=seconds%60;return `${hours?`${hours}:`:''}${hours?String(minutes).padStart(2,'0'):minutes}:${String(rest).padStart(2,'0')}`}
function describeSaveState(state:unknown,omitMatchTime=false):string|null{
  if(!state||typeof state!=='object')return null
  const snapshot=state as Record<string,unknown>
  const factions=Array.isArray(snapshot.factions)?snapshot.factions:[]
  if(!factions.length)return null
  const mapName=typeof snapshot.mapId==='string'?(MAPS[snapshot.mapId as MapId]?.name??snapshot.mapId):'未知地圖'
  const factionName=typeof factions[0]==='string'?(FACTIONS[factions[0] as Faction]?.name??factions[0]):'未知勢力'
  const eraIndex=Array.isArray(snapshot.era)&&typeof snapshot.era[0]==='number'?snapshot.era[0]:0
  const eraName=ERAS[eraIndex]??`第 ${eraIndex+1} 時代`
  const time=typeof snapshot.time==='number'&&Number.isFinite(snapshot.time)?snapshot.time:0
  const aiCount=Array.isArray(snapshot.aiTeams)?snapshot.aiTeams.length:0
  const difficulty=snapshot.aiDifficulty==='hard'?'困難':snapshot.aiDifficulty==='standard'?'標準':'容易'
  const ended=snapshot.draw===true?' · 已平手':typeof snapshot.winner==='number'?(snapshot.winner===0?' · 已獲勝':' · 已戰敗'):''
  return `${mapName}地圖 · ${factionName} · ${eraName}${omitMatchTime?'':` · 對局 ${formatSaveDuration(time)}`} · ${factions.length} 方${aiCount?` · AI ${difficulty}（${aiCount} 家）`:' · 無 AI'} · 核能規則${snapshot.nuclearEraEnabled===true?'開':'關'}${ended}`
}
function describeGameSave(target:RTSGame|null|undefined){
  if(!target)return '目前沒有戰局'
  return describeSaveState({mapId:target.mapId,factions:target.factions,era:target.era,time:target.time,aiTeams:target.factions.map((_,index)=>index).filter(index=>target.isAiTeam(index as Team)),aiDifficulty:target.aiDifficulty,nuclearEraEnabled:target.nuclearEraEnabled,winner:target.winner,draw:target.draw})??'戰局資訊無法讀取'
}
function describeStoredSave():{desc:string|null;exists:boolean}{
  let exists=false
  try{
    for(const key of [CHECKPOINT_KEY,...LEGACY_CHECKPOINT_KEYS]){
      const value=localStorage.getItem(key)
      if(!value)continue
      exists=true
      try{const desc=describeSaveState((JSON.parse(value) as {state?:unknown})?.state);if(desc)return{desc,exists}}catch{}
    }
  }catch{}
  return{desc:null,exists}
}
function describeReplaySave(parsed:unknown):string|null{
  if(!parsed||typeof parsed!=='object')return null
  const replay=parsed as {initial?:{state?:unknown};endTick?:unknown;actions?:unknown}
  const base=describeSaveState(replay.initial?.state,true)
  if(!base)return null
  const state=replay.initial?.state as {tick?:unknown}|undefined
  const startTick=typeof state?.tick==='number'?state.tick:0
  const endTick=typeof replay.endTick==='number'?replay.endTick:startTick
  const seconds=Math.max(0,(endTick-startTick)/20)
  const actions=Array.isArray(replay.actions)?replay.actions.length:0
  return `${base} · 全長約 ${formatSaveDuration(seconds)} · ${actions} 個指令`
}
function refreshCheckpointButtonTitles(){
  const stored=describeStoredSave(),current=game?describeGameSave(game):null
  const setLabel=(id:string,label:string)=>{const button=document.getElementById(id);if(button){button.title=label;button.setAttribute('aria-label',label)}}
  setLabel('save-checkpoint',stored.exists?`儲存戰局：覆蓋目前存檔（${stored.desc??'存檔內容無法讀取，可能損毀或版本不相容'}）；目前戰局：${current??'尚無戰局'}`:`儲存戰局：把目前戰局（${current??'尚無戰局'}）存到此裝置，之後可按「載入戰局」繼續`)
  setLabel('load-checkpoint',stored.exists?`載入戰局：${stored.desc??'存檔內容無法讀取，可能損毀或版本不相容'}；載入會取代目前戰局`:'載入戰局：此裝置尚無存檔，先按「儲存戰局」保存目前進度')
  exportSaveButton.title=`下載存檔：把目前戰局（${current??'尚無戰局'}）下載成檔案，換裝置也能上傳還原`
  importSaveButton.title='上傳存檔：選擇先前下載的存檔檔還原戰局；載入前會先顯示存檔內容讓你確認'
  setLabel('export-replay',`匯出重播：把目前戰局（${current??'尚無戰局'}）匯出成重播檔，之後可載入播放`)
  setLabel('choose-replay','載入重播：選擇重播檔播放；播放前會先顯示重播內容與全長讓你確認')
}
const pauseOverlayForCheckpointTitles=document.getElementById('pause')
if(pauseOverlayForCheckpointTitles&&typeof MutationObserver!=='undefined')new MutationObserver(()=>{if(!pauseOverlayForCheckpointTitles.classList.contains('hidden'))refreshCheckpointButtonTitles()}).observe(pauseOverlayForCheckpointTitles,{attributes:true,attributeFilter:['class']})
refreshCheckpointButtonTitles()
exportSaveButton.addEventListener('click',()=>{if(!game||online||replayMode){toast(!game?'目前沒有可下載的戰局。':online?'多人戰局目前不支援下載存檔。':'重播期間不能下載戰局存檔。');return}downloadJsonFile(JSON.stringify(game.checkpoint()),'nanhai-save');toast(`戰局存檔已下載（${describeGameSave(game)}）`)})
importSaveButton.addEventListener('click',()=>{if(online){toast('多人戰局不能載入單人存檔');return}checkpointFile.click()})
checkpointFile.addEventListener('change',async()=>{const file=checkpointFile.files?.[0];if(!file)return;const token=++checkpointImportToken,previousGame=game;try{if(online)throw new Error('多人戰局不能載入單人存檔');if(file.size>8*1024*1024)throw new Error('存檔超過 8 MiB 上限');const text=await file.text();if(token!==checkpointImportToken||game!==previousGame||online)return;const candidate=new RTSGame('jianguo');if(!candidate.restoreCheckpoint(JSON.parse(text)))throw new Error('存檔損毀或版本不相容');if(previousGame&&previousGame.winner===null&&!previousGame.draw&&!window.confirm(`上傳的存檔「${file.name}」內容：\n${describeGameSave(candidate)}\n\n載入會取代目前進行中的戰局，未儲存的進度會遺失。\n目前戰局：${describeGameSave(previousGame)}\n確定要載入嗎？`))return;clearControlGroups();game=candidate;playerTeam=0;started=true;frameRecoveryPaused=false;consecutiveFrameFailures=0;scheduleMapHelpCollapse();paused=false;replayMode=false;lastTime=0;accumulator=0;document.getElementById('pause')!.classList.add('hidden');document.getElementById('intro')!.classList.add('hidden');document.getElementById('top-hud')!.classList.remove('hidden');document.getElementById('bottom-hud')!.classList.remove('hidden');const home=game.buildings.find(building=>building.type==='hq'&&building.team===playerTeam);renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);updateHud();refreshCheckpointButtonTitles();toast(`已還原存檔（${describeGameSave(game)}）`)}catch(error){if(token===checkpointImportToken)toast(error instanceof Error?`載入存檔失敗：${error.message}`:'載入存檔失敗：檔案無法讀取')}finally{if(token===checkpointImportToken)checkpointFile.value=''}})
document.getElementById('save-checkpoint')!.addEventListener('click',()=>{
  if(!game){toast('目前沒有可儲存的戰局；請先開始一場單人遊戲。');return}
  try{const stored=describeStoredSave();if(stored.exists&&!window.confirm(`此裝置已有存檔：\n${stored.desc??'存檔內容無法讀取（可能損毀或版本不相容）'}\n\n要用目前戰局覆蓋嗎？覆蓋後舊存檔無法還原。\n目前戰局：${describeGameSave(game)}`))return;localStorage.setItem(CHECKPOINT_KEY,JSON.stringify(game.checkpoint()));refreshCheckpointButtonTitles();toast(`戰局已儲存（${describeGameSave(game)}）`)}
  catch{toast('儲存失敗：瀏覽器本機儲存空間不足或被停用；可改按「下載存檔」保存到檔案')}
})
document.getElementById('load-checkpoint')!.addEventListener('click',()=>{
  if(!game){toast('目前沒有可載入戰局；請先開始一場單人遊戲。');return}if(replayMode){toast('重播期間不能載入戰局，請先結束重播。');return}
  try{
    const savedEntries=[{key:CHECKPOINT_KEY,value:localStorage.getItem(CHECKPOINT_KEY)},...LEGACY_CHECKPOINT_KEYS.map(key=>({key,value:localStorage.getItem(key)}))]
    const stored=describeStoredSave();if(stored.exists&&game.winner===null&&!game.draw&&!window.confirm(`載入存檔：\n${stored.desc??'存檔內容無法讀取（可能損毀或版本不相容）'}\n\n會取代目前進行中的戰局，未儲存的進度會遺失。\n目前戰局：${describeGameSave(game)}\n確定要載入嗎？`))return
    let loadedKey:string|undefined
    for(const entry of savedEntries){if(!entry.value)continue;try{if(game.restoreCheckpoint(JSON.parse(entry.value))){loadedKey=entry.key;break}}catch{}}
    if(!loadedKey){toast(savedEntries.some(entry=>entry.value)?'戰局資料損毀或版本不相容':'找不到已儲存的戰局');return}
    if(loadedKey!==CHECKPOINT_KEY)try{localStorage.setItem(CHECKPOINT_KEY,JSON.stringify(game.checkpoint()))}catch(error){console.warn('Legacy checkpoint loaded but could not be migrated to the v15 storage key',error)}
    clearControlGroups();lastTime=0;accumulator=0;const home=game.buildings.find(building=>building.type==='hq'&&building.team===playerTeam);renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);updateHud();refreshCheckpointButtonTitles();toast(`已載入存檔（${describeGameSave(game)}）`)
  }catch{toast('載入失敗：儲存資料無法讀取')}
})
document.getElementById('export-replay')!.addEventListener('click',()=>{
  if(!game||online||replayMode){toast('重播匯出目前僅支援單人戰局');return}
  const data=game.replayData();if(!data){toast('目前無法匯出這場重播');return}
  downloadJsonFile(JSON.stringify(data),'nanhai-replay');toast(`重播檔已匯出（${describeReplaySave(data)??describeGameSave(game)}）`)
})
document.getElementById('choose-replay')!.addEventListener('click',()=>{if(online){toast('請先結束多人戰局，再從戰場選單載入重播檔');return}(document.getElementById('replay-file') as HTMLInputElement).click()})
document.getElementById('replay-file')!.addEventListener('change',async event=>{
  const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];if(!file)return
  if(file.size>32*1024*1024){toast('重播檔超過 32 MiB 上限，無法載入');input.value='';return}
  replaySeekToken++
  try{const parsedReplay:unknown=JSON.parse(await file.text()),replay=loadReplay(parsedReplay);if(!replay){toast('重播檔損毀或版本不相容');return}if(game&&started&&!replayMode&&game.winner===null&&!game.draw&&!window.confirm(`播放重播「${file.name}」：\n${describeReplaySave(parsedReplay)??'重播內容無法讀取'}\n\n會結束目前進行中的戰局，未儲存的進度會遺失。\n目前戰局：${describeGameSave(game)}\n確定要播放嗎？`))return;network.close();online=false;clearControlGroups();playerTeam=0;game=replay;started=true;frameRecoveryPaused=false;consecutiveFrameFailures=0;scheduleMapHelpCollapse();paused=false;replayMode=true;replayPlaying=true;replaySpeed=1;replayFinishNotified=false;buildMode=null;wallLineStart=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;lastTime=0;accumulator=0;document.getElementById('result')!.classList.add('hidden');document.getElementById('pause')!.classList.add('hidden');document.getElementById('intro')!.classList.add('hidden');document.getElementById('top-hud')!.classList.remove('hidden');document.getElementById('bottom-hud')!.classList.remove('hidden');const home=game.buildings.find(building=>building.type==='hq'&&building.team===0);renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);updateHud();toast(`重播播放中（${describeReplaySave(parsedReplay)??'內容無法讀取'}）`)}catch{toast('重播檔無法讀取')}finally{input.value=''}
})
const commandTabs=Array.from(document.querySelectorAll<HTMLButtonElement>('.tab'));commandTabs.forEach(b=>{b.addEventListener('click',()=>{tab=b.dataset.tab as typeof tab;commandTabs.forEach(v=>{v.classList.toggle('active',v===b);v.setAttribute('aria-selected',String(v===b))});renderCommands()});b.addEventListener('keydown',event=>{if(!['ArrowRight','ArrowLeft','Home','End'].includes(event.key))return;event.preventDefault();const visible=commandTabs.filter(v=>!v.hidden),index=visible.indexOf(b),next=event.key==='Home'?visible[0]:event.key==='End'?visible[visible.length-1]:visible[(index+(event.key==='ArrowRight'?1:-1)+visible.length)%visible.length];next?.focus();next?.click()})})
document.getElementById('nuclear-era-open')!.addEventListener('click',()=>{
  if(!game)return
  game.selected.clear()
  commandContextKey='general'
  tab='era'
  updateHud()
})

// 第 60 輪：建築選取說明正確化（不新增按鈕）
// 原本選到任何非主城建築，指令區都寫「查看訓練佇列與集合
// 點」、選取資訊都寫「右鍵地圖設定集合點」，但民居、教堂、
// 防空洞、城牆等根本不生產單位，右鍵設了集合點也沒有新兵
// 會前往，反而看不出這些建築正在做什麼。改為依建築類型顯示
// 正確用途與即時狀態：生產建築（主城／兵營／靶場／馬廄／
// 鑄造所／港口／機場／機甲工坊）保留訓練佇列與集合點說明；
// 民居顯示人口上限 +8 與被摧毀後會不會超額；防空洞顯示避
// 難拓荒者人數／8；教堂顯示治療範圍內傷兵與神父是否派出；
// 農田／植樹場／礦坑／石礦顯示資源點存量、再生與採集人
// 數；風力發電站／核電廠顯示每秒能源產量，核電廠受損提醒
// 被摧毀會爆炸；防禦塔顯示射程內可見敵軍；城牆／城門受損
// 提醒破口。全部是本機顯示文字，不下命令、不影響平衡與同
// 步格式。
const PRODUCER_BUILDING_TYPES=new Set<BuildingType>(['hq','barracks','range','stable','forge','dock','airfield','mech-yard'])
function buildingSelectionContext(building:BuildingState){
  const name=BUILDING_NAMES[building.type]
  if(building.progress<1)return `${name}｜施工中 ${Math.floor(building.progress*100)}%，完工後才發揮作用；可派拓荒者點它協助施工`
  if(building.type==='hq')return '主城｜升級時代、研發科技、訓練拓荒者；滑鼠右鍵可設定生產集合點'
  if(PRODUCER_BUILDING_TYPES.has(building.type))return `${name}｜查看訓練佇列與集合點；右鍵地圖設定新兵集合點${building.type==='mech-yard'?'；受傷巨神兵右鍵點工坊可返廠修復':''}`
  if(building.type==='house')return '民居｜人口上限 +8；被摧毀後上限立刻少 8，受損時記得派拓荒者修理'
  if(building.type==='church')return '教堂｜陸上傷兵進入 230 範圍會自動派出神父治療；按 Alt+\' 逐一巡覽教堂'
  if(building.type==='shelter')return '防空洞｜最多收容 8 名拓荒者避難；空襲時選拓荒者點防空洞進入'
  if(building.type==='farm'||building.type==='plantation'||building.type==='mine'||building.type==='quarry')return `${name}｜形成可再生資源點，派拓荒者右鍵點資源點採集；按 Alt+Y 逐一巡覽資源建築`
  if(building.type==='windfarm')return '風力發電站｜每秒生產 0.4 能源；被摧毀後停止生產'
  if(building.type==='nuclear-plant')return '核電廠｜每秒生產 1.2 能源；被摧毀時會爆炸並留下永久焦土，務必守衛'
  if(building.type==='tower')return '防禦塔｜自動攻擊射程 260 內的敵軍（含空軍）；按 Q 巡覽受損防線'
  if(building.type==='wall')return '城牆｜阻擋敵軍地面部隊；受損快倒時派拓荒者修理、派部隊守破口'
  if(building.type==='gate')return '城門｜己方與盟軍可通行、阻擋敵軍；受損快倒時派拓荒者修理'
  return '前哨｜資源存放點與領地據點；拓荒者採集後可就近存放，不必回主城'
}
function buildingSelectionStatus(building:BuildingState){
  if(!game)return''
  if(PRODUCER_BUILDING_TYPES.has(building.type))return building.rallyPoint?` · 集合點 ${Math.round(building.rallyPoint.x)}, ${Math.round(building.rallyPoint.y)} · 右鍵可更改`:' · 右鍵地圖設定集合點'
  const ratio=building.hp/building.maxHp
  if(building.type==='house'){
    if(building.progress<1)return' · 完工後人口上限 +8'
    const population=game.population(building.team),cap=game.populationCap(building.team)
    const queued=game.buildings.filter(item=>item.team===building.team).reduce((sum,item)=>sum+item.queue.reduce((queuedSum,queuedItem)=>queuedSum+UNIT[queuedItem.type].pop,0),0)
    return ` · 人口上限 +8（目前 ${population}／${cap}${queued?`，佇列佔 ${queued}`:''}）${population+queued>cap-8?' · 這棟被摧毀後上限會不足、無法再訓練，先修理或多蓋民居':''}`
  }
  if(building.type==='shelter'){
    const occupants=game.units.filter(unit=>unit.shelteredIn===building.id).length
    return ` · 避難拓荒者 ${occupants}／8${occupants?'，可在指令區疏散':''}`
  }
  if(building.type==='church'){
    if(building.progress<1)return' · 完工後傷兵進入 230 範圍會自動派出神父'
    const wounded=game.units.filter(unit=>unit.team===building.team&&unit.hp>0&&unit.hp<unit.maxHp-1&&unit.type!=='priest'&&!unit.healer&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&UNIT[unit.type].domain==='land'&&Math.hypot(unit.x-building.x,unit.y-building.y)<=230).length
    const priest=game.units.some(unit=>unit.team===building.team&&(unit.type==='priest'||unit.healer)&&unit.hp>0&&unit.targetId===building.id)
    return wounded?` · 治療範圍內傷兵 ${wounded} 名，${priest?'神父已派出治療中':'神父即將派出'}`:' · 治療範圍內沒有傷兵，閒置中'
  }
  if(building.type==='farm'||building.type==='plantation'||building.type==='mine'||building.type==='quarry'){
    const node=game.nodes.find(candidate=>candidate.sourceBuildingId===building.id)
    if(!node)return building.progress<1?' · 完工後形成可再生資源點':' · 資源點已消失'
    const gatherers=game.units.filter(unit=>unit.team===building.team&&unit.hp>0&&unit.harvestId===node.id).length
    return ` · ${RESOURCE_NAMES[node.type]}存量 ${Math.floor(node.amount)}／${node.maxAmount}，每秒再生 ${node.regrowthRate}，採集拓荒者 ${gatherers} 名${gatherers?'':'，沒人採集，派拓荒者右鍵點資源點'}${node.amount<node.maxAmount*0.15?'，快採完了':''}`
  }
  if(building.type==='windfarm')return building.progress<1?' · 完工後每秒生產 0.4 能源':' · 每秒生產 0.4 能源'
  if(building.type==='nuclear-plant')return building.progress<1?' · 完工後每秒生產 1.2 能源':` · 每秒生產 1.2 能源${ratio<=0.3?' · 快被摧毀了，被摧毀會爆炸並留下永久焦土，立刻修理並派兵守衛':''}`
  if(building.type==='tower'){
    if(building.progress<1)return' · 完工後自動攻擊射程 260 內的敵軍'
    const enemies=game.units.filter(unit=>unit.hp>0&&!game!.isAlly(building.team,unit.team)&&game!.isVisible(building.team,unit)&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&Math.hypot(unit.x-building.x,unit.y-building.y)<=260).length
    return enemies?` · 射程內有 ${enemies} 名可見敵軍，正在自動攻擊`:' · 射程 260 內沒有可見敵軍'
  }
  if(building.type==='wall'||building.type==='gate')return ratio<=0.3?` · 快被摧毀了，倒下後就是防線破口，派拓荒者修理${building.type==='gate'?'；己方與盟軍可通行':''}`:building.type==='gate'?' · 己方與盟軍可通行，阻擋敵軍':' · 阻擋敵軍地面部隊'
  return ' · 資源存放點，拓荒者可就近存放採集資源'
}
// 第 61 輪：單位選取說明正確化（不新增按鈕）
// 原本選到任何作戰單位，指令區都寫「作戰部隊｜右鍵移動／
// 攻擊；按 P 設巡邏，按 G 設防守位置」，但運輸船根本沒有巡
// 邏／守衛按鈕（行為控制對運輸船隱藏），神父與艦載機是自動
// 單位不能手動下令，防空砲車、野戰炮、艦艇、飛機的定位與相
// 剋也完全看不出來。改為依兵種顯示正確用途：陸軍寫相剋與弱
// 點，運輸船寫登船／卸載，艦艇寫海戰定位，飛機寫續航與返航
// 整補，神父／艦載機明說自動行動。選取資訊另外依 COUNTERS
// 相剋表列出最剋的目標與最怕的敵人（數字直接取自相剋表，不
// 另外寫死），防空砲車顯示射程內可見敵機，運輸船顯示載員組
// 成，神父顯示治療對象。全部是本機顯示文字，不下命令、不影
// 響平衡與同步格式。
function unitSelectionContext(unit:UnitState){
  const name=UNIT_NAMES[unit.type]
  if(unit.type==='worker')return '拓荒者｜點未完工己方建築可續建或協助施工；施工期間無法改派'
  if(unit.type==='priest')return '神父｜由教堂自動派出治療傷兵，不能手動下令；按 Alt+P 逐一巡覽神父'
  if(unit.type==='giant-mech')return '巨神兵｜右鍵移動／攻擊，可在淺水涉行；受傷後右鍵己方機甲工坊可返廠修復'
  if(unit.type==='b2')return touchControls?'B-2 核轟炸機｜點地面只指定飛行航點；按「核打擊」後點地面指定爆心':'B-2 核轟炸機｜右鍵只指定飛行航點；按「核打擊」後左鍵指定爆心，Esc 取消核打擊模式'
  if(unit.type==='transport')return '運輸船｜最多載 4 名陸軍；選陸軍右鍵點船登船，靠岸後選船右鍵點陸地卸載'
  if(unit.type==='carrier-plane')return '艦載機｜由航空母艦自動出動與返艦整補，不能手動下令；保護航母就是保護艦載機'
  if(unit.type==='infantry')return '步兵｜近戰屏障，剋騎兵、護衛弓箭兵與野戰炮；不能攻擊空軍，怕弓箭兵集火'
  if(unit.type==='archer')return '弓箭兵｜射程 180，剋步兵；耐久最低，怕騎兵近身，要有步兵擋在前面'
  if(unit.type==='cavalry')return '騎兵｜速度最快，剋弓箭兵與野戰炮，適合突襲；怕步兵正面攔截'
  if(unit.type==='cannon')return '野戰炮｜攻城主力，打建築傷害 1.8 倍；移動最慢、裝填 3.1 秒，怕騎兵突襲，要派護衛'
  if(unit.type==='aa-vehicle')return '防空砲車｜地面唯一能打空軍的兵種，射程 205；對地面部隊很弱，要派陸軍保護'
  if(unit.type==='gunboat')return '武裝帆船｜早期海戰主力，剋運輸船；右鍵移動／攻擊，P 巡邏、G 守衛海域'
  if(unit.type==='fastboat')return '魚雷艇｜速度最快的艦艇，剋運輸船與武裝帆船；怕戰艦、防空驅逐艦與鐵甲戰艦'
  if(unit.type==='warship')return '戰艦｜射程 310 的主力艦，也能炮擊岸上建築；怕鐵甲戰艦與轟炸機'
  if(unit.type==='destroyer')return '防空驅逐艦｜艦隊防空主力，剋各種飛機；護衛運輸船與航母時最有用'
  if(unit.type==='armoredship')return '鐵甲戰艦｜耐久與火力最高的炮艦，炮擊建築最強；速度慢，怕轟炸機與艦載機'
  if(unit.type==='carrier')return '航空母艦｜七架艦載機自動出擊與整補；本體速度慢，派防空驅逐艦與艦艇護衛'
  if(unit.type==='aircraft')return '偵察機｜視野最廣，適合探路與找敵軍；火力弱，續航到時自動返航整補'
  if(unit.type==='interceptor')return '截擊機｜空戰主力，剋偵察機、轟炸機與 B-2；怕防空砲車、防空驅逐艦與防禦塔'
  if(unit.type==='bomber')return '轟炸機｜對建築與艦艇傷害最高；怕截擊機與各種防空火力，續航到時自動返航'
  return `${name}｜右鍵移動／攻擊；按 P 設巡邏，按 G 設防守位置`
}
// 第 62 輪：建造／訓練指令卡用途說明（不新增按鈕）
// 原本建造卡只寫成本（只有植樹場／城牆／城門有用途），訓練卡
// 只寫成本（只有巨神兵／航空母艦有用途），而且兩種卡都看不到
// 建造／訓練時間，訓練卡也看不到佔多少人口，玩家要蓋要訓之前
// 無從判斷。改為每張卡先寫用途，再寫成本與時間（訓練卡加人
// 口），數字直接取自 BUILDING／TRAIN_TIME／UNIT 規格，不另外
// 寫死。全部是本機顯示文字，不下命令、不影響平衡與同步格式。
// 第 63 輪：時代／研究／市場指令卡說明（不新增按鈕）
// 第 62 輪修了建造／訓練卡；時代卡只寫成本與耗時，看不到升上去
// 解鎖什麼；研究卡可研發時看不到在哪座建築研究、需哪個時代；
// 市場卡看不到目前存量、最多可換幾次與換完剩多少。本輪補齊：
// 解鎖清單直接取自 BUILDING／UNIT／TECHNOLOGIES 的 era 規格
// （需另研發科技的建築與兵種會註明），存量取自目前錢包，
// 全部是本機顯示文字，不下命令、不影響平衡與同步格式。
function eraUnlockText(next:number){
  if(!game||next<1||next>4)return ''
  const techNote:Record<string,string>={windfarm:'（需研發再生能源）','nuclear-plant':'（需研發核工程）','mech-yard':'（需研發巨神兵工程）','giant-mech':'（需研發巨神兵工程）',b2:'（需研發戰略核武）'}
  const buildings=Object.entries(BUILDING).filter(([,spec])=>spec.era===next).map(([type])=>BUILDING_NAMES[type as BuildingType]+(techNote[type]??''))
  const units=Object.entries(UNIT).filter(([type,spec])=>spec.era===next&&type!=='carrier-plane').map(([type])=>UNIT_NAMES[type as UnitType]+(techNote[type]??''))
  const techs=Object.values(TECHNOLOGIES).filter(spec=>spec.era===next&&(!spec.faction||spec.faction===game!.factions[playerTeam])).map(spec=>spec.name)
  const parts=[buildings.length?`建築：${buildings.join('、')}`:'',units.length?`兵種：${units.join('、')}`:'',techs.length?`科技：${techs.join('、')}`:''].filter(Boolean)
  return parts.length?`解鎖${parts.join('；')}`:''
}
function buildingCardPurpose(type:BuildingType){
  if(type==='house')return '人口上限 +8'
  if(type==='farm')return '形成可再生食物點，完工後派拓荒者採集'
  if(type==='plantation')return '形成可再生木材點，完工後派拓荒者採集'
  if(type==='mine')return '須蓋在金屬礦脈附近，形成可再生金屬點'
  if(type==='quarry')return '須蓋在石堆附近，形成可再生石材點'
  if(type==='church')return '陸上傷兵進入 230 範圍自動派出神父治療'
  if(type==='barracks')return '訓練步兵'
  if(type==='range')return '訓練弓箭兵'
  if(type==='outpost')return '資源存放點與領地據點，拓荒者可就近存放'
  if(type==='tower')return '自動攻擊射程 260 內的敵軍（含空軍）'
  if(type==='wall')return '阻擋敵軍地面部隊，可連續配置；巨神兵與飛機可越過'
  if(type==='gate')return '己方與盟軍可通行，敵軍必須摧毀或繞行'
  if(type==='stable')return '訓練騎兵'
  if(type==='forge')return '訓練野戰炮與防空砲車'
  if(type==='dock')return '訓練運輸船與各種艦艇，須蓋在水邊'
  if(type==='airfield')return '訓練偵察機、截擊機、轟炸機與 B-2'
  if(type==='windfarm')return '每秒生產 0.4 能源'
  if(type==='shelter')return '最多收容 8 名拓荒者避難'
  if(type==='nuclear-plant')return '每秒生產 1.2 能源；被摧毀會爆炸留下永久焦土'
  if(type==='mech-yard')return '訓練巨神兵，受傷巨神兵可返廠修復'
  return '主城'
}
function unitCardPurpose(type:UnitType){
  if(type==='worker')return '採集資源、建造與修理建築'
  if(type==='infantry')return '近戰屏障，剋騎兵，護衛弓箭兵與野戰炮'
  if(type==='archer')return '射程 180，剋步兵，怕騎兵近身'
  if(type==='cavalry')return '速度最快，剋弓箭兵與野戰炮，怕步兵攔截'
  if(type==='cannon')return '攻城主力，打建築 1.8 倍，怕騎兵突襲'
  if(type==='transport')return '最多載 4 名陸軍跨海登陸'
  if(type==='gunboat')return '早期海戰主力，剋運輸船'
  if(type==='fastboat')return '速度最快的艦艇，剋運輸船與武裝帆船'
  if(type==='warship')return '射程 310 的主力艦，也能炮擊岸上建築'
  if(type==='destroyer')return '艦隊防空主力，剋各種飛機'
  if(type==='armoredship')return '耐久與火力最高的炮艦，炮擊建築最強'
  if(type==='carrier')return '七架艦載機自動出擊，可右鍵指定集火目標'
  if(type==='aircraft')return '視野最廣，適合探路與找敵軍'
  if(type==='interceptor')return '空戰主力，剋偵察機、轟炸機與 B-2'
  if(type==='bomber')return '對建築與艦艇傷害最高，怕防空火力'
  if(type==='b2')return '裝載一枚核彈，核打擊指定爆心'
  if(type==='aa-vehicle')return '地面唯一能打空軍的兵種，射程 205'
  if(type==='giant-mech')return '近戰攻擊單位與建築，可在淺水涉行'
  return UNIT_NAMES[type]
}
function counterTargetName(type:UnitType|BuildingType){return type in UNIT_NAMES?UNIT_NAMES[type as UnitType]:BUILDING_NAMES[type as BuildingType]}
function unitSelectionStatus(unit:UnitState){
  if(!game)return''
  const parts:string[]=[]
  const strengths=Object.entries(COUNTERS[unit.type]).filter(([,value])=>(value??1)>1.05).sort((a,b)=>(b[1]??1)-(a[1]??1))
  if(strengths.length){
    const buildingStrength=strengths.find(([type])=>!(type in UNIT_NAMES))
    const named=strengths.filter(([type])=>type in UNIT_NAMES).slice(0,2).map(([type,value])=>`${counterTargetName(type as UnitType)} ${(value??1).toFixed(2)} 倍`)
    if(buildingStrength)named.push(`建築 ${(buildingStrength[1]??1).toFixed(2)} 倍`)
    parts.push(`剋 ${named.join('、')}`)
  }
  const threats=(Object.keys(COUNTERS) as Array<UnitType|'tower'>).filter(attacker=>attacker!=='tower'&&(COUNTERS[attacker][unit.type]??1)>=1.25).sort((a,b)=>(COUNTERS[b as UnitType][unit.type]??1)-(COUNTERS[a as UnitType][unit.type]??1)).slice(0,2)
  if(threats.length)parts.push(`怕 ${threats.map(attacker=>UNIT_NAMES[attacker as UnitType]).join('、')}`)
  if(UNIT[unit.type].range>0&&unit.type!=='worker')parts.push(`射程 ${UNIT[unit.type].range}`)
  if(unit.type==='aa-vehicle'){
    const enemyAir=game.units.filter(enemy=>enemy.hp>0&&!game!.isAlly(unit.team,enemy.team)&&game!.isVisible(unit.team,enemy)&&UNIT[enemy.type].domain==='air'&&Math.hypot(enemy.x-unit.x,enemy.y-unit.y)<=UNIT[unit.type].range).length
    parts.push(enemyAir?`射程內有 ${enemyAir} 架可見敵機，正在防空`:'射程內沒有可見敵機')
  }
  if(unit.type==='transport'){
    const passengers=game.units.filter(passenger=>passenger.embarkedOn===unit.id&&passenger.hp>0)
    if(passengers.length){
      const composition=Object.entries(passengers.reduce<Record<string,number>>((counts,passenger)=>{const passengerName=UNIT_NAMES[passenger.type];counts[passengerName]=(counts[passengerName]??0)+1;return counts},{})).map(([passengerName,count])=>`${passengerName}×${count}`).join('、')
      parts.push(`載有 ${composition}${passengers.length>=4?'（已滿載）':''}，靠岸後右鍵點陸地卸載`)
    }else parts.push('空船，選陸軍右鍵點船登船')
  }
  if(unit.type==='priest'){
    const patient=unit.healingTargetId!==undefined?game.units.find(candidate=>candidate.id===unit.healingTargetId&&candidate.hp>0):undefined
    parts.push(patient?`正在治療${UNIT_NAMES[patient.type]}（耐久 ${Math.round(patient.hp/patient.maxHp*100)}%）`:'正趕往傷兵或返回教堂')
  }
  if(unit.hp/unit.maxHp<=0.3&&unit.type!=='priest')parts.push(unit.type==='giant-mech'?'耐久不超過三成，右鍵點機甲工坊返廠修復':UNIT[unit.type].domain==='land'?'耐久不超過三成，撤回教堂 230 範圍治療':UNIT[unit.type].domain==='sea'?'耐久不超過三成，撤離戰場保船':'耐久不超過三成，避開防空火力等返航整補')
  return parts.length?` · ${parts.join(' · ')}`:''
}
function updateCommandContext(selected:Array<UnitState|RTSGame['buildings'][number]>){
  const tabs=Array.from(document.querySelectorAll<HTMLButtonElement>('.tab')),panel=document.getElementById('command-context')!,art=document.getElementById('selection-art')!
  const single=selected.length===1?selected[0]:null,key=!single?(selected.length?`group-${selected.length}`:'general'):'queue'in single?`building-${single.type}`:`unit-${single.type}`
  const allowed:string[]=!single?['build','train','era','research','market']:('queue'in single)?single.type==='hq'?['era','research','train']:UNIT_BUILD_TABS(single.type):single.type==='worker'?['build','train']:[]
  const contextualDefault=allowed[0]
  // Era, research and market are team-wide commands. Keep them reachable while
  // a unit or non-HQ building is selected, including on mobile where the
  // right-side nuclear-era shortcut is hidden.
  const globalTabs=['era','research','market']
  for(const globalTab of globalTabs)if(!allowed.includes(globalTab))allowed.push(globalTab)
  if(key!==commandContextKey){commandContextKey=key;if(contextualDefault)tab=contextualDefault as typeof tab;else if(!globalTabs.includes(tab))tab='era'}
  if(!allowed.includes(tab)&&allowed.length)tab=allowed[0] as typeof tab
  tabs.forEach(button=>{button.hidden=!allowed.includes(button.dataset.tab??'');button.classList.toggle('active',button.dataset.tab===tab);button.setAttribute('aria-selected',String(button.dataset.tab===tab))})
  // 第 83 輪：下方指令分頁與行為按鈕資訊正確化（只改 main.ts，不新增按鈕）。
  // 原本建造／訓練／時代／研究／市場五個分頁只有名稱、沒有停留／朗讀
  // 說明：看不出每個分頁裡有什麼、為什麼選了作戰部隊或建築後建造／
  // 訓練分頁會消失、時代／研究／市場為什麼永遠都在，也沒寫方向鍵
  // 切換分頁。攻擊／防禦／巡邏／拆除四顆行為按鈕說明固定，看不出
  // 選取部隊目前各有幾名是哪種行為、混合狀態、幾名正在巡邏或拆除、
  // 停戰期間不能拆除。取消選取也沒寫會清掉幾個選取。本輪補齊：
  // 分頁寫內容、目前分頁、依選取顯示或隱藏的原因與方向鍵；行為
  // 按鈕寫目前人數與混合狀態；全部本機顯示文字，不改命令、平衡
  // 與同步格式。
  const tabInfo:Record<string,string>={build:'選建築卡片後點地面選址，需要先選取可用拓荒者',train:'選單位卡片加入生產建築佇列，Shift+點一次排 5 名（資源與人口足夠時）',era:'查看下一時代條件、缺額與解鎖內容，全隊共用',research:'研發科技，全隊共用，需要對應研究設施',market:'以固定匯率交換資源，全隊共用'}
  const tabVisibility=!single?(selected.length?'已選取多個單位，建造／訓練依選取內容顯示；時代／研究／市場是全隊指令，永遠顯示':'未選取時五個分頁都顯示；時代／研究／市場是全隊指令，永遠顯示'):('queue'in single)?(single.type==='hq'?'選取主城時顯示時代／研究／訓練；建造分頁要選拓荒者才出現':allowed.includes('train')?'選取生產建築時顯示訓練；建造分頁要選拓荒者才出現，時代／研究／市場是全隊指令、永遠顯示':'此建築沒有訓練項目，只剩時代／研究／市場全隊指令；建造分頁要選拓荒者才出現'):single.type==='worker'?'選取拓荒者時顯示建造／訓練；時代／研究／市場是全隊指令，永遠顯示':'選取作戰單位時沒有建造／訓練分頁，右鍵下令、用攻擊／防禦／巡邏控制；時代／研究／市場是全隊指令，永遠顯示'
  tabs.forEach(button=>{const name=button.dataset.tab??'',label=button.textContent?.trim()||name,text=`指令分頁「${label}」${name===tab?'（目前分頁）':''}：${tabInfo[name]??''}。${tabVisibility}。分頁上按左右方向鍵切換，Home／End 跳到第一／最後一個分頁。`;if(button.title!==text){button.title=text;button.setAttribute('aria-label',text)}})
  const context=!single?(selected.length?`已選取 ${selected.length} 個單位 · 右鍵下令`: '選取單位或建築，查看專屬操作'):('queue'in single)?buildingSelectionContext(single):unitSelectionContext(single)
  panel.textContent=context
  const contextTitle=`目前選取操作：${context}。下方分頁依選取內容顯示，時代／研究／市場是全隊指令、永遠顯示。`
  if(panel.title!==contextTitle){panel.title=contextTitle;panel.setAttribute('aria-label',contextTitle)}
  art.className='selection-art';art.replaceChildren();art.style.backgroundImage='';art.style.backgroundPosition='';art.style.backgroundSize=''
  delete art.dataset.selectionId
  art.removeAttribute('aria-label')
  if(single){art.dataset.selectionId=String(single.id);art.setAttribute('aria-label',`所選${'queue'in single?BUILDING_NAMES[single.type]:UNIT_NAMES[single.type]}特寫`)}
  if(single&&'queue'in single&&(single.type==='mech-yard'||single.type==='nuclear-plant')){art.style.backgroundImage=`url('${single.type==='mech-yard'?mechYardImageUrl:nuclearPlantImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center';art.classList.add('building-preview')}
  else if(single&&'queue'in single&&(single.type==='wall'||single.type==='gate'))drawFortificationSelection(art,single.type,single.team)
  else if(single&&'queue'in single){const era=game?.era[single.team]??0;if(single.type==='plantation'){art.style.backgroundImage=`url('${plantationImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else if(single.type==='house'&&era>0&&era<4){art.style.backgroundImage=`url('${eraHouseSheetUrls[era]}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else if(single.type==='windfarm'&&era===0){art.style.backgroundImage=`url('${windfarmImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else if(single.type==='church'){art.style.backgroundImage=`url('${churchImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else if(single.type==='quarry'){art.style.backgroundImage=`url('${quarryImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else if(single.type==='shelter'){art.style.backgroundImage=`url('${shelterImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center';art.classList.add('building-preview')}else if(single.type==='mine'){art.style.backgroundImage=`url('${mineImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center'}else{const [column,row]=buildingSpriteCell[single.type]??[0,0];art.style.backgroundImage=`url('${buildingEraSheetUrls[era]}')`;art.style.backgroundSize='400% 300%';art.style.backgroundPosition=`${column/3*100}% ${row/2*100}%`}art.classList.add('building-preview')}
  else if(single&&'carrying'in single&&single.type==='b2'){art.style.backgroundImage=`url('${b2ImageUrl}')`;art.style.backgroundSize='400% 400%';art.style.backgroundPosition='0% 0%';art.classList.add('unit-preview')}
  else if(single&&'carrying'in single&&single.type==='giant-mech'){const column=giantMechFacingColumn(single.heading??0);art.style.backgroundImage=`url('${giantMechImageUrl}')`;art.style.backgroundSize='400% 400%';art.style.backgroundPosition=`${column/3*100}% 0%`;art.classList.add('unit-preview')}
  else if(single&&'carrying'in single&&single.type==='carrier'){art.style.backgroundImage=`url('${carrierImageUrl}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center';art.classList.add('unit-preview')}
  else if(single&&'carrying'in single&&single.type==='aa-vehicle'){art.style.backgroundImage=`url('${aaVehicleSheetUrls[game?.factions[single.team]??chosen]}')`;art.style.backgroundSize='contain';art.style.backgroundPosition='center';art.classList.add('unit-preview')}
  else if(single&&'carrying'in single){const sprite=unitSpriteArt(single.type,game?.factions[single.team]??chosen,game?.era[single.team]??0);art.style.backgroundImage=`url('${sprite.url}')`;art.style.backgroundSize='400% 400%';art.style.backgroundPosition=`${sprite.index%4/3*100}% ${Math.floor(sprite.index/4)/3*100}%`;art.classList.add('unit-preview')}
}

function UNIT_BUILD_TABS(type:BuildingType):string[]{return Object.entries(UNIT).some(([unitType,unit])=>unit.home===type&&unitType!=='priest')?['train']:[]}

function drawFortificationSelection(art:HTMLElement,type:'wall'|'gate',team:Team){
  const canvas=document.createElement('canvas');canvas.width=448;canvas.height=336;canvas.setAttribute('aria-hidden','true')
  const c=canvas.getContext('2d');if(!c)return
  c.scale(2,2);c.translate(0,0)
  const accent=FACTIONS[game?.factions[team]??chosen].color
  c.fillStyle='#0008';c.beginPath();c.ellipse(112,270,84,18,0,0,Math.PI*2);c.fill()
  if(type==='wall'){
    c.fillStyle='#4c4a43';c.strokeStyle='#1f292b';c.lineWidth=3;c.fillRect(20,112,184,132);c.strokeRect(20,112,184,132)
    for(let i=0;i<5;i++){
      const x=23+i*36.5;c.fillStyle=i%2?'#777267':'#908777';c.fillRect(x,116,34,60)
      c.fillStyle=i%2?'#928a7b':'#777267';c.fillRect(x,181,34,59)
      c.strokeStyle='#4d4a43';c.lineWidth=2;c.strokeRect(x,116,34,60);c.strokeRect(x,181,34,59)
      if(i%2===0){c.fillStyle='#a49a87';c.fillRect(x+3,101,28,15);c.strokeRect(x+3,101,28,15)}
    }
    c.fillStyle=accent;c.globalAlpha=.92;c.fillRect(23,190,178,7);c.globalAlpha=1
  }else{
    for(const x of [42,152]){c.fillStyle='#777267';c.strokeStyle='#242c2d';c.lineWidth=4;c.fillRect(x,72,54,176);c.strokeRect(x,72,54,176);c.fillStyle='#a69c86';c.fillRect(x-5,64,64,17);c.strokeRect(x-5,64,64,17);for(let row=0;row<4;row++){c.fillStyle='#554f45';c.fillRect(x+4,103+row*32,46,4)}}
    c.fillStyle='#51392b';c.strokeStyle='#bd9b63';c.lineWidth=4;c.fillRect(78,111,90,132);c.strokeRect(78,111,90,132)
    c.fillStyle='#35291f';c.fillRect(84,118,78,119);c.strokeStyle='#d5b477';c.lineWidth=2;c.beginPath();c.moveTo(123,118);c.lineTo(123,237);c.stroke()
    c.fillStyle='#e6ce91';c.beginPath();c.arc(116,177,3,0,Math.PI*2);c.arc(130,177,3,0,Math.PI*2);c.fill()
    c.fillStyle=accent;c.fillRect(44,248,160,7)
  }
  art.replaceChildren(canvas);art.classList.add('fortification-preview')
}

function actionButton(name:string,glyph:string,cost:string,locked:boolean,handler:()=>void,progress:{percent:number;label:string}|null=null,lockHint='目前尚未解鎖或條件不足'){return createActionButton(name,glyph,cost,locked,handler,progress,lockHint,()=>{commandGridPointerInside=false},()=>{commandGridPointerReleased=true;setTimeout(()=>{if(commandGridPointerReleased){commandGridPointerReleased=false;commandGridDeferred=false;updateHud()}},0)})}
function nuclearFuelHarvestButton(nextEra:number){
  if(!game?.nuclearEraEnabled||game.era[playerTeam]<2||game.era[playerTeam]>=4||game.wallets[playerTeam].fuel>=ERA_COST[nextEra].fuel)return null
  const home=game.buildings.find(building=>building.team===playerTeam&&building.type==='hq')
  const region=home?landRegionAt(game.mapId,home.x,home.y):-1
  const node=game.nodes.filter(candidate=>candidate.type==='fuel'&&(candidate.amount>0||game!.naturalNodeRegrowthRate(candidate)>0)&&landRegionAt(game!.mapId,candidate.x,candidate.y)===region).sort((a,b)=>Math.hypot(a.x-(home?.x??0),a.y-(home?.y??0))-Math.hypot(b.x-(home?.x??0),b.y-(home?.y??0))||a.id-b.id)[0]
  const workers=game.units.filter(unit=>unit.team===playerTeam&&unit.type==='worker'&&unit.hp>0&&!unit.healer&&unit.buildingId===undefined&&unit.embarkedOn===null&&unit.shelteredIn===undefined).sort((a,b)=>Math.hypot(a.x-(node?.x??0),a.y-(node?.y??0))-Math.hypot(b.x-(node?.x??0),b.y-(node?.y??0))||a.id-b.id).slice(0,2)
  const ids=workers.map(worker=>worker.id)
  return actionButton('派工採集能源','⛏',node?`派最近的 ${ids.length} 名拓荒者前往燃料礦；能源可供時代升級使用`:'本島沒有可採集的燃料礦',!node||!ids.length,()=>{
    if(!game||!node||!ids.length)return
    const action={kind:'command' as const,x:node.x,y:node.y,ids}
    if(online&&(network.role==='guest'||network.authoritative)){act(action);return}
    if(game.command(node.x,node.y,playerTeam,ids)){toast('已派拓荒者採集能源');updateHud()}
  },null,node&&ids.length?`點擊後會派 ${ids.length} 名拓荒者前往燃料礦。`:'需要本島有燃料礦與可派遣拓荒者。')
}
function nuclearFuelTradeButton(nextEra:number){
  if(!game?.nuclearEraEnabled||game.era[playerTeam]<2||game.era[playerTeam]>=4||game.wallets[playerTeam].fuel>=ERA_COST[nextEra].fuel||!game.hasTech(playerTeam,'trade'))return null
  const deficit=ERA_COST[nextEra].fuel-game.wallets[playerTeam].fuel,trades=Math.min(Math.ceil(deficit/45),Math.floor(game.wallets[playerTeam].wood/180))
  return actionButton('木材兌換能源','⇄',trades?`一次兌換 ${trades} 次，取得 ${trades*45} 能源`:'至少需要 180 木材兌換 45 能源',!trades,()=>{
    if(!game||!trades)return
    if(online&&(network.role==='guest'||network.authoritative)){for(let index=0;index<trades;index++)act({kind:'trade',deal:'wood-energy'});return}
    let completed=0
    while(completed<trades&&game.trade('wood-energy',playerTeam))completed++
    if(completed){toast(`已兌換 ${completed*45} 能源`);updateHud()}
  },null,trades?`以 ${trades*180} 木材換取 ${trades*45} 能源，直接補足時代升級缺額。`:'需要先研發區域貿易，並準備至少 180 木材。')
}
function replayTime(tick:number){const seconds=Math.floor(tick*.05);return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`}
// 第 25 輪：重播播放操作（不新增按鈕）
// 重播原本只能用滑鼠按暫停、拖進度條；空白鍵在重播時還會跳警報。
// 現在空白鍵/K 暫停繼續、J/L 前後跳 10 秒（Shift 跳 60 秒）、[/] 調速度，
// 進度條與速度選單同步顯示，螢幕閱讀器讀得到目前時間。
async function seekReplayTo(targetTick:number){const current=game;if(!current||!replayMode)return;const clamped=Math.max(current.replayStartTick,Math.min(current.replayEndTick,Math.round(targetTick)));if(clamped===current.tick&&!current.replayComplete){updateReplayControls();return}const token=++replaySeekToken;const wasPlaying=replayPlaying;replayPlaying=false;lastTime=0;accumulator=0;const ok=await current.seekReplayAsync(clamped,()=>token!==replaySeekToken||game!==current);if(token!==replaySeekToken)return;if(ok){replayPlaying=wasPlaying&&!current.replayComplete;replayFinishNotified=false;document.getElementById('result')!.classList.add('hidden');updateHud()}else replayPlaying=wasPlaying;lastTime=0;accumulator=0;updateReplayControls()}
function toggleReplayPlayback(announce=false){if(!game||!replayMode)return;replaySeekToken++;if(game.replayComplete){game.seekReplay(game.replayStartTick);replayFinishNotified=false;document.getElementById('result')!.classList.add('hidden');replayPlaying=true}else replayPlaying=!replayPlaying;lastTime=0;accumulator=0;updateReplayControls();if(announce)toast(replayPlaying?'重播繼續播放':'重播已暫停（空白鍵繼續，J／L 前後跳 10 秒）')}
function cycleReplaySpeed(step:number){const speeds=[.5,1,2,4];const index=Math.max(0,Math.min(speeds.length-1,speeds.indexOf(replaySpeed)+step));replaySpeed=speeds[index];updateReplayControls();toast(`重播速度 ${replaySpeed}×`)}
function updateReplayControls(){if(!game||!replayMode)return;const grid=document.getElementById('command-grid')!;const button=grid.querySelector<HTMLButtonElement>('#replay-toggle');const slider=grid.querySelector<HTMLInputElement>('#replay-seek');const label=grid.querySelector<HTMLOutputElement>('#replay-time');const speed=grid.querySelector<HTMLSelectElement>('#replay-speed');if(speed&&document.activeElement!==speed)speed.value=String(replaySpeed);if(button)button.textContent=game.replayComplete?'從頭播放':replayPlaying?'暫停':'繼續';if(slider){slider.min=String(game.replayStartTick);slider.max=String(game.replayEndTick);if(document.activeElement!==slider)slider.value=String(game.tick);slider.setAttribute('aria-valuetext',`${replayTime(Number(slider.value))} / ${replayTime(game.replayEndTick)}`)}if(label&&document.activeElement!==slider)label.textContent=`${replayTime(game.tick)} / ${replayTime(game.replayEndTick)}${game.replayComplete?` · 狀態驗證${game.replayVerified?'通過':'失敗'}`:''}`}
function renderReplayControls(grid:HTMLElement){if(!grid.querySelector('.replay-controls')){grid.replaceChildren();const panel=document.createElement('div');panel.className='replay-controls';const button=document.createElement('button');button.id='replay-toggle';button.className='gold-button';button.title='暫停／繼續重播（空白鍵或 K）';button.addEventListener('click',()=>toggleReplayPlayback());const speed=document.createElement('select');speed.id='replay-speed';speed.setAttribute('aria-label','重播速度');speed.title='重播速度（[／] 調整）';for(const value of [.5,1,2,4]){const option=document.createElement('option');option.value=String(value);option.textContent=`${value}×`;speed.append(option)}speed.value=String(replaySpeed);speed.addEventListener('change',()=>{replaySpeed=Number(speed.value)||1});const slider=document.createElement('input');slider.type='range';slider.id='replay-seek';slider.step='1';slider.setAttribute('aria-label','重播進度');slider.title='重播進度（J／L 前後跳 10 秒，Shift+J／L 跳 60 秒）';const label=document.createElement('output');label.id='replay-time';slider.addEventListener('input',()=>{replaySeekToken++;label.textContent=`${replayTime(Number(slider.value))} / ${replayTime(game?.replayEndTick??0)}`;slider.setAttribute('aria-valuetext',label.textContent)});slider.addEventListener('change',()=>{void seekReplayTo(Number(slider.value))});panel.append(button,speed,slider,label);grid.append(panel)}updateReplayControls()}
let commandShiftClick=false
commandGrid.addEventListener('click',event=>{commandShiftClick=event.shiftKey},true)
function queueTraining(type:UnitType,count=1){if(!game||battleHolding)return;const selectedBuilding=game.buildings.find(building=>building.team===playerTeam&&game!.selected.has(building.id)&&building.type===UNIT[type].home&&building.progress>=1);const producer=selectedBuilding??game.buildings.find(building=>building.team===playerTeam&&building.type===UNIT[type].home&&building.progress>=1);const producerId=producer?.id;if(online&&(network.role==='guest'||network.authoritative)){let sent=0;if(!game.trainFailureReason(type,playerTeam,producerId)){const unit=UNIT[type];let limit=count;for(const resource of Object.keys(RESOURCE_NAMES) as Resource[])if(unit.cost[resource]>0)limit=Math.min(limit,Math.floor(game.wallets[playerTeam][resource]/unit.cost[resource]));if(unit.pop>0)limit=Math.min(limit,Math.floor((game.populationCap(playerTeam)-game.population(playerTeam))/unit.pop));if(type==='b2')limit=Math.min(limit,game.nuclearWarheads[playerTeam]);for(let i=0;i<Math.max(0,limit);i++){act({kind:'train',unit:type,...(producerId===undefined?{}:{producerId})});sent++}}if(producer&&sent)game.selected=new Set([producer.id]);toast(sent?UNIT_NAMES[type]+' ×'+sent+' 已送至'+BUILDING_NAMES[UNIT[type].home]+'佇列'+(sent<count?'（資源或人口只夠排 '+sent+' 名）':''):game.trainFailureReason(type,playerTeam,producerId));updateHud();return}let queued=0;while(queued<count&&game.train(type,playerTeam,producerId))queued++;if(queued){if(producer)game.selected=new Set([producer.id]);toast(UNIT_NAMES[type]+' ×'+queued+' 已加入'+BUILDING_NAMES[UNIT[type].home]+'佇列，完成後從此處出兵'+(queued<count?'；只排得下 '+queued+' 名：'+game.trainFailureReason(type,playerTeam,producerId):''));updateHud()}else toast(game.trainFailureReason(type,playerTeam,producerId))}
// 第 64 輪：佇列與施工等待時間（不新增按鈕）
// 取消訓練卡等候中的項目只寫「佇列中第 N 項」，看不到還要等
// 多久；訓練卡佇列中只寫人數；選取生產建築只寫佇列總數；
// 取消施工卡只寫返還，看不到施工進度與還要多久。本輪補齊：
// 佇列只有第一項在倒數，等候項的 remaining 是完整訓練時間，
// 所以第 N 項完成時間＝前面各項 remaining 累加；施工速度取自
// BUILDING.buildTime 與實際在工地範圍內工作的拓荒者人數。
// 全部是本機顯示文字，不下命令、不影響平衡與同步格式。
function trainingQueueEta(building:{queue:Array<{remaining:number}>},index:number){return Math.ceil(building.queue.slice(0,index+1).reduce((sum,item)=>sum+item.remaining,0))}
function trainingQueueTotalEta(building:{queue:Array<{remaining:number}>}){return building.queue.length?trainingQueueEta(building,building.queue.length-1):0}
function trainingQueueComposition(building:{queue:Array<{type:UnitType}>}){return Object.entries(building.queue.reduce<Record<string,number>>((counts,item)=>{counts[UNIT_NAMES[item.type]]=(counts[UNIT_NAMES[item.type]]??0)+1;return counts},{})).map(([name,count])=>count>1?`${name}×${count}`:name).join('、')}
function cancelTrainingLabel(building:{queue:Array<{type:UnitType;remaining:number}>},index:number){const queued=building.queue[index];const refund=queued.type==='b2'?'取消返還未完成材料 75% 及預留核彈':'取消返還未完成材料 75%';return index===0?`訓練中 ${Math.ceil(queued.remaining)} 秒${building.queue.length>1?` · 佇列共 ${building.queue.length} 名，全部約 ${trainingQueueTotalEta(building)} 秒`:''} · ${refund}`:`佇列第 ${index+1} 項 · 約 ${trainingQueueEta(building,index)} 秒後完成 · ${refund}`}
function constructionStatusText(building:BuildingState){if(!game)return '';const assigned=game.units.filter(unit=>unit.buildingId===building.id&&unit.hp>0&&unit.embarkedOn===null);const workRadius=building.type==='dock'?BUILDING.dock.radius+55:BUILDING[building.type].radius+30;const working=assigned.filter(unit=>Math.hypot(unit.x-building.x,unit.y-building.y)<=workRadius);const percent=Math.floor(building.progress*100);if(!working.length)return assigned.length?`施工 ${percent}% · ${assigned.length} 名拓荒者趕路中，到了才會繼續施工`:`施工 ${percent}% · 停工：選取拓荒者後點此續建`;const eta=Math.max(1,Math.ceil((1-building.progress)*BUILDING[building.type].buildTime/working.length));return `施工 ${percent}% · ${working.length} 名拓荒者施工中，約 ${eta} 秒完工（多派拓荒者可加速）`}
function refreshCommandProgress(){
  if(!game)return
  const completeCard=(card:HTMLButtonElement,label:string)=>{card.disabled=true;card.classList.add('locked');card.title=`${card.querySelector('strong')?.textContent??'操作'}｜${label}`;card.setAttribute('aria-label',card.title);const small=card.querySelector('small');if(small)small.textContent=label;const bar=card.querySelector<HTMLElement>('[role="progressbar"]');const fill=bar?.querySelector<HTMLElement>('i');if(bar)bar.setAttribute('aria-valuenow','100');if(fill)fill.style.width='100%'}
  for(const card of Array.from(commandGrid.querySelectorAll<HTMLButtonElement>('.command-button'))){
    let value:number|undefined,label=''
    if(card.dataset.cancelTrainingProducerId){const building=game.buildings.find(item=>item.id===Number(card.dataset.cancelTrainingProducerId)&&item.team===playerTeam),index=Number(card.dataset.cancelTrainingQueueIndex),queued=building?.queue[index];if(!queued){completeCard(card,'訓練已完成或中斷');continue}value=index===0?(1-queued.remaining/TRAIN_TIME[queued.type])*100:0;label=cancelTrainingLabel(building,index)}
    else if(card.dataset.cancelConstructionId){const building=game.buildings.find(item=>item.id===Number(card.dataset.cancelConstructionId)&&item.team===playerTeam);if(!building||building.progress>=1){completeCard(card,'施工已完成或中斷');continue}value=building.progress*100;label=`${constructionStatusText(building)} · 取消返還未施工材料 75%`}
    else if(card.dataset.cancelNuclearBomb==='true'){const queue=game.nuclearBombQueue[playerTeam];if(!queue){completeCard(card,'核彈製造已完成或中斷');continue}value=(1-queue.remaining/queue.total)*100;label=`核彈製造中 ${Math.ceil(queue.remaining)} 秒 · 取消返還未完成材料 75%`}
    else if(card.dataset.cancelResearch==='true'){const queue=game.researchQueue[playerTeam];if(!queue){completeCard(card,'研究已完成或取消');continue}const site=game.buildings.some(building=>building.team===playerTeam&&building.type===TECHNOLOGIES[queue.tech].building&&building.hp>0&&building.progress>=1);value=(1-queue.remaining/queue.total)*100;label=site?`研發中 ${Math.ceil(queue.remaining)} 秒`:'研究暫停（缺少研究設施）'}
    else if(card.dataset.cancelB2ReloadId){const unit=game.units.find(item=>item.id===Number(card.dataset.cancelB2ReloadId)&&item.team===playerTeam&&item.type==='b2');if(!unit||unit.nuclearReloadRemaining===undefined){completeCard(card,'B-2 補彈已完成或中斷');continue}value=(1-unit.nuclearReloadRemaining/unit.nuclearReloadTotal!)*100;label=`B-2 補彈中 ${Math.ceil(unit.nuclearReloadRemaining)} 秒`}
    else if(card.dataset.researchTech&&game.hasTech(playerTeam,card.dataset.researchTech as TechId)){card.disabled=true;card.classList.add('locked');const label='已研發';card.title=`${TECHNOLOGIES[card.dataset.researchTech as TechId].name}｜${label}`;card.setAttribute('aria-label',card.title);const small=card.querySelector('small');if(small)small.textContent=label;continue}
    if(card.dataset.trainUnit){
      const type=card.dataset.trainUnit as UnitType
      const buildings=game.buildings.filter(building=>building.team===playerTeam&&building.type===UNIT[type].home&&building.progress>=1&&(!card.dataset.producerId||building.id===Number(card.dataset.producerId)))
      const entries=buildings.flatMap(building=>building.queue.map((item,index)=>({item,index,building,eta:trainingQueueEta(building,index)}))).filter(entry=>entry.item.type===type)
      const active=entries.find(entry=>entry.index===0)
      if(active){value=(1-active.item.remaining/TRAIN_TIME[type])*100;label=`訓練中 ${Math.ceil(active.item.remaining)} 秒${entries.length>1?` · 共 ${entries.length} 名，全部約 ${Math.max(...entries.map(entry=>entry.eta))} 秒`:''}`}
      else if(entries.length){value=0;label=`佇列中 ${entries.length} 名 · 最早約 ${Math.min(...entries.map(entry=>entry.eta))} 秒完成`}
    }else if(card.dataset.progressKind==='era'){
      const pending=game.eraQueue[playerTeam]
      if(pending){value=(1-pending.remaining/pending.total)*100;label=`升級中 ${Math.ceil(pending.remaining)} 秒`}
    }else if(card.dataset.researchTech){
      const pending=game.researchQueue[playerTeam]
      if(pending&&pending.tech===card.dataset.researchTech){value=(1-pending.remaining/pending.total)*100;label=`研發中 ${Math.ceil(pending.remaining)} 秒`}
    }
    if(value===undefined)continue
    const percent=Math.max(0,Math.min(100,value))
    card.classList.add('working')
    const bar=card.querySelector<HTMLElement>('[role="progressbar"]')
    const fill=bar?.querySelector<HTMLElement>('i')
    if(bar)bar.setAttribute('aria-valuenow',String(Math.floor(percent)))
    if(fill)fill.style.width=`${percent}%`
    const small=card.querySelector('small')
    if(small)small.textContent=label
    card.title=`${card.querySelector('strong')?.textContent??'操作'}｜${label}`;card.setAttribute('aria-label',card.title)
  }
}
function islandWoodImportPlan(shortage:number,metalAvailable:number,foodAvailable:number):{deal:TradeDeal;purchases:number;payment:number;receive:number;resource:Resource}|null{
  if(!game||shortage<=0)return null
  const researched=game.hasTech(playerTeam,'trade')
  const options:Array<{deal:TradeDeal;resource:Resource;cost:number;receive:number;available:number}>=[
    {deal:'metal-wood',resource:'metal',cost:researched?160:240,receive:researched?100:120,available:metalAvailable},
    {deal:'food-wood',resource:'food',cost:researched?300:500,receive:100,available:foodAvailable}
  ]
  for(const option of options){
    if(game.tradeFailureReason(option.deal,playerTeam))continue
    const purchases=Math.ceil(shortage/option.receive),payment=purchases*option.cost
    if(payment<=option.available)return{deal:option.deal,purchases,payment,receive:option.receive,resource:option.resource}
  }
  return null
}
function importIslandWoodFor(purchases:number,subject:string,onReady:()=>void,deal:TradeDeal='metal-wood'){
  if(!game||purchases<1)return
  if(battleHolding){toast('等待全軍就緒期間無法補木');return}
  const onlineCommand=online&&(network.role==='guest'||network.authoritative)
  const woodPerTrade=deal==='food-wood'?100:game.hasTech(playerTeam,'trade')?100:120
  if(onlineCommand){
    if(activeIslandWoodImport){toast('目前有一串群島補木交易正在確認，完成後才能開始下一串。');return}
    const sourceGame=game,sourceRound=roundId,transactionId=++islandWoodImportSequence
    let completed=0
    activeIslandWoodImport=transactionId
    const release=()=>{if(activeIslandWoodImport===transactionId)activeIslandWoodImport=0}
    const requestNext=()=>{
      if(game!==sourceGame||roundId!==sourceRound||!online){release();return}
      if(completed===purchases){release();toast(`已為${subject}補充 ${completed*woodPerTrade} 木材`);onReady();return}
      act({kind:'trade',deal},(ok,message)=>{
        if(game!==sourceGame||roundId!==sourceRound||!online){release();return}
        if(!ok){release();toast(`木材採購完成 ${completed}/${purchases} 筆；${message}`);updateHud();renderCommands();return}
        completed++;requestNext()
      })
    }
    requestNext()
    return
  }
  let completed=0
  for(;completed<purchases;completed++)if(!game.trade(deal,playerTeam))break
  if(completed===purchases){toast(`已為${subject}補充 ${completed*woodPerTrade} 木材`);onReady()}
  else toast(`木材採購完成 ${completed}/${purchases} 筆；${game.tradeFailureReason(deal,playerTeam)||'資源狀態已改變'}`)
  updateHud();renderCommands()
}
function renderCommands(){const grid=commandGrid;if(!game)return;if(replayMode){renderReplayControls(grid);return}const allowAfterClick=commandGridPointerReleased;commandGridPointerReleased=false;const pointerInside=!allowAfterClick&&commandGridPointerInside,keyboardFocus=!allowAfterClick&&grid.contains(document.activeElement);const eraCard=grid.querySelector<HTMLButtonElement>('.command-button[data-progress-kind="era"]');const displayedEraTarget=Number(eraCard?.dataset.eraTarget);const nextEraTarget=game.era[playerTeam]+1;const eraSemanticsChanged=eraCard!==null&&displayedEraTarget!==nextEraTarget;if(commandGridPointerDown||(!eraSemanticsChanged&&(pointerInside||keyboardFocus))){commandGridDeferred=true;refreshCommandProgress();return}if(eraSemanticsChanged)commandGridDeferred=false;grid.replaceChildren();const selected=[...game.selected].map(id=>[...game!.units,...game!.buildings].find(item=>item.id===id)).filter((item):item is UnitState|RTSGame['buildings'][number]=>Boolean(item));updateCommandContext(selected);const teamWideTab=tab==='era'||tab==='research'||tab==='market';const cancelTarget=!teamWideTab&&selected.length===1&&'queue'in selected[0]&&selected[0].progress<1?selected[0]:null;if(cancelTarget){const cancelConstructionCard=actionButton('取消施工','×','返還未施工材料的 75%',false,()=>{const id=cancelTarget.id;if(online&&(network.authoritative||network.role==='guest'))act({kind:'cancel-construction',buildingId:id});else if(game?.cancelConstruction(id,playerTeam)){toast('已取消施工，未施工材料已返還');updateHud()}},{percent:cancelTarget.progress*100,label:`${constructionStatusText(cancelTarget)} · 取消返還未施工材料 75%`});cancelConstructionCard.dataset.cancelConstructionId=String(cancelTarget.id);grid.append(cancelConstructionCard);return}const reloadingB2=!teamWideTab&&selected.length===1&&'carrying'in selected[0]&&selected[0].type==='b2'&&selected[0].nuclearReloadRemaining!==undefined?selected[0]:null;if(reloadingB2){const progress={percent:Math.max(0,Math.min(100,(1-reloadingB2.nuclearReloadRemaining!/reloadingB2.nuclearReloadTotal!)*100)),label:`B-2 補彈中 ${Math.ceil(reloadingB2.nuclearReloadRemaining!)} 秒 · 取消後返還預留核彈`};const card=actionButton('取消補彈','×','取消補彈並返還預留核彈',false,()=>{if(online&&(network.role==='guest'||network.authoritative))act({kind:'cancel-b2-reload',unitId:reloadingB2.id});else if(game?.cancelB2Reload(reloadingB2.id,playerTeam)){toast('B-2 補彈已取消，核彈已返還庫存');updateHud()}},progress);card.dataset.cancelB2ReloadId=String(reloadingB2.id);grid.append(card);return}if(!teamWideTab&&selected.length>0&&!selected.every(item=>'carrying'in item&&item.type==='worker')&&!selected.some(item=>'queue'in item)){grid.innerHTML='<div class="context-help">部隊已選取。右鍵可移動或攻擊；作戰部隊可用攻擊、防禦、巡邏控制。</div>';return}if(!teamWideTab&&selected.length===1&&'queue'in selected[0]&&!Object.entries(UNIT).some(([unitType,unit])=>unit.home===selected[0].type&&unitType!=='priest')&&selected[0].type!=='hq'&&selected[0].type!=='shelter'){grid.innerHTML='<div class="context-help">選取主城可升級時代與研發；選取生產建築可查看訓練佇列。</div>';return}
  const selectedShelter=selected.length===1&&'queue'in selected[0]&&selected[0].type==='shelter'?selected[0]:null;if(!teamWideTab&&selectedShelter){const occupants=game.units.filter(unit=>unit.shelteredIn===selectedShelter.id);if(occupants.length)grid.append(actionButton('撤出避難人員','↗',`目前 ${occupants.length}/8 人`,false,()=>{if(online&&(network.role==='guest'||network.authoritative))act({kind:'shelter',buildingId:selectedShelter.id,ids:occupants.map(unit=>unit.id),enter:false});else if(game?.evacuateShelter(selectedShelter.id,playerTeam)){toast(`已撤出 ${occupants.length} 名人員`);updateHud()}else toast('撤出失敗：請確認避難所與人員狀態')}));else grid.innerHTML='<div class="context-help">選取拓荒者後，右鍵點此防空洞即可進入。</div>';return}
  if(tab==='build'){
    const workers=selected.filter((item):item is UnitState=>'carrying'in item&&item.type==='worker')
    const availableBuilders=workers.filter(worker=>worker.buildingId===undefined&&worker.embarkedOn===null)
    const builderLocked=availableBuilders.length===0
    const builderHint=workers.length===0?'請先選取一名我方拓荒者':'目前選取的拓荒者都在施工或搭乘中，請另選可用拓荒者'
    for(const type of ['house','farm','plantation','mine','quarry','church','barracks','range','outpost','tower','wall','gate','stable','forge','dock','airfield','windfarm','shelter','nuclear-plant','mech-yard'] as BuildingType[]){
      const spec=BUILDING[type]
      const needsRenewables=type==='windfarm'&&!game.hasTech(playerTeam,'renewables')
      const needsNuclearEngineering=type==='nuclear-plant'&&!game.hasTech(playerTeam,'nuclear-engineering')
      const needsMechEngineering=type==='mech-yard'&&!game.hasTech(playerTeam,'giant-mech-engineering')
      const techLocked=needsRenewables||needsNuclearEngineering||needsMechEngineering
      const eraLocked=game.era[playerTeam]<spec.era
      const locked=eraLocked||techLocked||builderLocked
      const techHint=needsNuclearEngineering?'需要先研發核工程':needsMechEngineering?'需要先研發巨神兵工程':'需要先研發再生能源'
      const lockHint=eraLocked?`${ERAS[spec.era]}尚未解鎖`:techLocked?techHint:builderHint
      const missing=(Object.keys(RESOURCE_NAMES) as Resource[]).filter(resource=>game!.wallets[playerTeam][resource]<spec.cost[resource])
      const missingHint=missing.length?`資源不足：${missing.map(resource=>`${RESOURCE_NAMES[resource]}需 ${spec.cost[resource]}（目前 ${Math.floor(game!.wallets[playerTeam][resource])}）`).join('、')}${game!.mapId==='isles'&&spec.cost.wood>game!.wallets[playerTeam].wood?`。群島應急匯率：${game!.hasTech(playerTeam,'trade')?'160 金屬或 300 食物換 100 木材':'240 金屬換 120 木材，或 500 食物換 100 木材'}`:''}`:costText(spec.cost)
      const hint=`${buildingCardPurpose(type)} · ${techLocked?techHint:eraLocked?`${ERAS[spec.era]}解鎖`:builderLocked?builderHint:missingHint} · 建造 ${spec.buildTime} 秒`
      const woodOnlyShortage=game.mapId==='isles'&&missing.length===1&&missing[0]==='wood'&&spec.cost.wood>game.wallets[playerTeam].wood
      const importPlan=woodOnlyShortage&&!locked?islandWoodImportPlan(spec.cost.wood-game.wallets[playerTeam].wood,game.wallets[playerTeam].metal-spec.cost.metal,game.wallets[playerTeam].food-spec.cost.food):null
      const canEmergencyImportWood=!!importPlan
      const cardName=canEmergencyImportWood?`先補木：${BUILDING_NAMES[type]}`:BUILDING_NAMES[type]
      const cardHint=canEmergencyImportWood?`${buildingCardPurpose(type)} · 自動以${RESOURCE_NAMES[importPlan!.resource]}交易 ${importPlan!.purchases} 次（支付 ${importPlan!.payment} ${RESOURCE_NAMES[importPlan!.resource]}，取得 ${importPlan!.purchases*importPlan!.receive} 木材），保留建築付款資源；完成後直接進入選址。`:woodOnlyShortage?`${buildingCardPurpose(type)} · 木材需 ${spec.cost.wood}（目前 ${Math.floor(game.wallets[playerTeam].wood)}）；可用金屬或食物應急換木，並須保留建築本身所需資源 · 建造 ${spec.buildTime} 秒`:hint
      grid.append(actionButton(cardName,icon(type),cardHint,locked&&!canEmergencyImportWood,()=>{
        if(importPlan){importIslandWoodFor(importPlan.purchases,BUILDING_NAMES[type],()=>{buildMode=type;wallLineStart=null;renderer.buildGhost=type;syncCommandModeUi();toast(`木材備妥：選擇地點建造${BUILDING_NAMES[type]}，Shift+左鍵可連續建造，右鍵取消`)},importPlan.deal);return}
        buildMode=type;wallLineStart=null;renderer.buildGhost=type;syncCommandModeUi()
        toast(type==='mine'?'選擇金屬礦脈附近的陸地建造礦坑，右鍵取消':type==='quarry'?'選擇石堆附近的陸地建造石礦，完工後會補充石材；右鍵取消':type==='plantation'?'選擇陸地建造植樹場，完工後會形成可再生木材林，派拓荒者採集；右鍵取消':type==='wall'?'先點牆線起點，再點終點；沿線配置牆段，拓荒者會逐段施工，Shift+點終點可接續拉下一段，右鍵取消':type==='gate'?'先點城門線起點，再點終點；沿線配置門段，拓荒者會逐段施工，Shift+點終點可接續拉下一段，右鍵取消':`選擇地點建造${BUILDING_NAMES[type]}，Shift+左鍵可連續建造，右鍵取消`)
      },null,lockHint))
    }
  }
  else if(tab==='train'){
    const selectedProducer=game.buildings.find(building=>building.team===playerTeam&&game!.selected.has(building.id)&&building.progress>=1&&Object.entries(UNIT).some(([unitType,unit])=>unit.home===building.type&&unitType!=='priest'))
    if(selectedProducer)selectedProducer.queue.forEach((queued,index)=>{const progress={percent:index===0?Math.max(0,Math.min(100,(1-queued.remaining/TRAIN_TIME[queued.type])*100)):0,label:cancelTrainingLabel(selectedProducer,index)};const card=actionButton(`取消${UNIT_NAMES[queued.type]}訓練`,'×',queued.type==='b2'?'取消後返還未完成材料 75% 及預留核彈':'取消後返還未完成材料的 75%',false,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'cancel-training',producerId:selectedProducer.id,queueIndex:index});return}if(game?.cancelTraining(selectedProducer.id,index,playerTeam)){toast(queued.type==='b2'?'B-2 訓練已取消，材料與核彈已返還':'訓練已取消，未完成材料返還 75%');updateHud()}else toast('訓練取消失敗：佇列狀態已改變')},progress);card.dataset.cancelTrainingProducerId=String(selectedProducer.id);card.dataset.cancelTrainingQueueIndex=String(index);grid.append(card)})
    if(game.hasTech(playerTeam,'strategic-nuclear-weapons')){
      const queue=game.nuclearBombQueue[playerTeam],progress=queue?{percent:Math.max(0,Math.min(100,(1-queue.remaining/queue.total)*100)),label:`核彈製造中 ${Math.ceil(queue.remaining)} 秒 · 取消返還未完成材料 75%`}:null
      const bombReason=game.nuclearBombFailureReason(playerTeam)
      const bombCost=`庫存 ${game.nuclearWarheads[playerTeam]}/9 · 320 金屬、360 能源 · 製造 32 秒`
      if(queue){const card=actionButton('取消核彈製造','×','取消後返還未完成材料的 75%',false,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'cancel-nuclear-bomb',team:playerTeam});return}if(game?.cancelNuclearBomb(playerTeam)){toast('核彈製造已取消，未完成材料返還 75%');updateHud()}else toast('目前沒有進行中的核彈製造')},progress);card.dataset.cancelNuclearBomb='true';grid.append(card)}
      else grid.append(actionButton('製造核彈',icon('b2'),bombReason||bombCost,!!bombReason,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'manufacture-nuclear-bomb',team:playerTeam});return}if(game?.manufactureNuclearBomb(playerTeam)){toast('開始製造核彈');updateHud()}else toast(game?.nuclearBombFailureReason(playerTeam)||'無法製造核彈')},progress,bombReason||undefined))
    }
    for(const type of ['worker','infantry','archer','cavalry','cannon','transport','gunboat','fastboat','warship','destroyer','armoredship','carrier','aircraft','interceptor','bomber','b2','aa-vehicle','giant-mech'] as UnitType[]){
      const unit=UNIT[type]
      if(selectedProducer&&selectedProducer.type!==unit.home)continue
      const producers=selectedProducer?[selectedProducer]:game.buildings.filter(building=>building.team===playerTeam&&building.type===unit.home&&building.progress>=1)
      const queues=producers.flatMap(producer=>producer.queue.map((item,index)=>({item,index,producer}))).filter(entry=>entry.item.type===type)
      const active=queues.find(entry=>entry.index===0)
      const queueEtas=queues.map(entry=>trainingQueueEta(entry.producer,entry.index));const progress=active?{percent:Math.max(0,Math.min(100,(1-active.item.remaining/TRAIN_TIME[type])*100)),label:'訓練中 '+Math.ceil(active.item.remaining)+' 秒'+(queues.length>1?' · 共 '+queues.length+' 名，全部約 '+Math.max(...queueEtas)+' 秒':'')+(selectedProducer?' · 所選建築':' · 生產建築 '+active.producer.id)}:queues.length?{percent:0,label:'佇列中 '+queues.length+' 名 · 最早約 '+Math.min(...queueEtas)+' 秒完成'+(selectedProducer?' · 所選建築':'')}:null
      const eraLocked=game.era[playerTeam]<unit.era
      const hasProducer=producers.length>0
      const needsMechEngineering=type==='giant-mech'&&!game.hasTech(playerTeam,'giant-mech-engineering')
      const needsNuclearWeapons=type==='b2'&&!game.hasTech(playerTeam,'strategic-nuclear-weapons')
      const noWarhead=type==='b2'&&game.nuclearWarheads[playerTeam]<1
      const locked=eraLocked||needsMechEngineering||needsNuclearWeapons||noWarhead||!hasProducer
      const lockHint=eraLocked?ERAS[unit.era]+'尚未解鎖':needsMechEngineering?'需要先完成巨神兵工程研究':needsNuclearWeapons?'需要先完成戰略核武研究':noWarhead?'需要先製造核彈':'需要'+BUILDING_NAMES[unit.home]
      const airCombatHint=game.canAttackAir(type)?undefined:'不能攻擊空軍；可用防空砲車、艦艇或空軍反制，防禦塔會自動對空'
      const trainingHint=needsMechEngineering?'需要巨神兵工程科技':needsNuclearWeapons?'需要戰略核武科技':noWarhead?'需要一枚核彈；訓練後即裝載':eraLocked?ERAS[unit.era]+'解鎖':!hasProducer?'需要'+BUILDING_NAMES[unit.home]:costText(unit.cost)
      const failure=game.trainFailureReason(type,playerTeam,selectedProducer?.id)
      const resourceHint=failure.startsWith('資源不足：')?`${failure}${game.mapId==='isles'&&unit.domain==='sea'&&failure.includes('木材需')?' 可用金屬或食物應急換木。':''}`:trainingHint
      const trainingCardHint=[unitCardPurpose(type),resourceHint,`訓練 ${TRAIN_TIME[type]} 秒`,`人口 ${unit.pop}`,airCombatHint].filter(Boolean).join(' · ')
      const isWoodOnlyShortage=failure.startsWith('資源不足：')&&game!.mapId==='isles'&&unit.domain==='sea'&&unit.cost.wood>game!.wallets[playerTeam].wood&&(Object.keys(unit.cost) as Resource[]).every(resource=>resource==='wood'||game!.wallets[playerTeam][resource]>=unit.cost[resource])
      const importPlan=isWoodOnlyShortage&&!locked?islandWoodImportPlan(unit.cost.wood-game.wallets[playerTeam].wood,game.wallets[playerTeam].metal-unit.cost.metal,game.wallets[playerTeam].food-unit.cost.food):null
      const canEmergencyImportWood=!!importPlan
      const cardName=canEmergencyImportWood?`先補木：${UNIT_NAMES[type]}`:UNIT_NAMES[type]
      const reserveHint=isWoodOnlyShortage&&!canEmergencyImportWood?`${unitCardPurpose(type)} · 木材需 ${unit.cost.wood}（目前 ${Math.floor(game.wallets[playerTeam].wood)}）；可用金屬或食物應急換木，並須保留船隻本身所需資源 · 訓練 ${TRAIN_TIME[type]} 秒 · 人口 ${unit.pop}`:trainingCardHint
      const cardHint=(canEmergencyImportWood?`${unitCardPurpose(type)} · 自動以${RESOURCE_NAMES[importPlan!.resource]}交易 ${importPlan!.purchases} 次（支付 ${importPlan!.payment} ${RESOURCE_NAMES[importPlan!.resource]}，取得 ${importPlan!.purchases*importPlan!.receive} 木材），保留船隻付款資源；完成後直接加入訓練佇列。`:reserveHint)+' · Shift+點一次排 5 名，右鍵點卡取消佇列最後一名'
      const card=actionButton(cardName,icon(type),cardHint,locked&&!canEmergencyImportWood,()=>{
        if(importPlan){importIslandWoodFor(importPlan.purchases,UNIT_NAMES[type],()=>queueTraining(type,commandShiftClick?5:1),importPlan.deal);return}
        queueTraining(type,commandShiftClick?5:1)
      },canEmergencyImportWood?null:progress,lockHint)
      if(!canEmergencyImportWood)card.dataset.trainUnit=type
      if(selectedProducer)card.dataset.producerId=String(selectedProducer.id)
      grid.append(card)
    }
  }
  else if(tab==='era'){const next=game.era[playerTeam]+1,pending=game.eraQueue[playerTeam],progress=pending?{percent:Math.max(0,Math.min(100,(1-pending.remaining/pending.total)*100)),label:`升級中 ${Math.ceil(pending.remaining)} 秒`}:null;if(next<=game.maxEra){const reason=game.advanceFailureReason(playerTeam),card=actionButton(`進入${ERAS[next]}`,icon('era'),`${reason?reason+' · ':''}${costText(ERA_COST[next])} · ${eraUnlockText(next)}`,!!reason,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'advance'});return}if(game?.advance(playerTeam)){toast(`開始升級：${ERAS[next]}`);updateHud()}else toast(game!.advanceFailureReason(playerTeam)||'升級未能開始')},progress,reason||'');card.dataset.progressKind='era';card.dataset.eraTarget=String(next);grid.append(card)}else grid.append(actionButton('已達最高時代',icon('era'),ERAS[game.maxEra],true,()=>{}));const requirement=document.createElement('p');requirement.className='era-help era-requirements';requirement.textContent=eraRequirementText(next,pending);grid.append(requirement);const fuelGather=nuclearFuelHarvestButton(next),fuelTrade=nuclearFuelTradeButton(next);if(fuelGather)grid.append(fuelGather);if(fuelTrade)grid.append(fuelTrade);const nuclearStatus=document.createElement('p');nuclearStatus.className='era-help nuclear-era-status';const nuclearTitle=document.createElement('strong');nuclearTitle.textContent='核能時代：';const nuclearCopy=document.createElement('span');const nuclearBlocker=game.era[playerTeam]===3?game.advanceFailureReason(playerTeam):'',status=nuclearEraStatus({enabled:game.nuclearEraEnabled,era:game.era[playerTeam],pendingTarget:pending?.target??null,pendingRemaining:pending?.remaining??null,blocker:nuclearBlocker,eras:ERAS,nextEraRequirement:`${costText(ERA_COST[4])}；能源可採集燃料或由風力發電站生產`});nuclearCopy.textContent=status.state==='blocked'?nuclearUpgradeBlockerCopy(nuclearBlocker):status.details;nuclearStatus.dataset.nuclearState=status.state;nuclearStatus.append(nuclearTitle,nuclearCopy);grid.append(nuclearStatus);const help=document.createElement('p');help.className='era-help';help.textContent=`目前軍備：${['拓荒武裝：步兵、弓箭兵','青銅軍備：騎兵與鍛刃工藝','火砲時代：野戰炮與海軍重砲','航空時代：轟炸機與截擊機','核能軍備：巨神兵與 B-2 核打擊'][game.era[playerTeam]]}。升級時代會逐步解鎖新武器與兵種；研究可再提升相應部隊戰力。`;grid.append(help)}
  else if(tab==='research'){const activeResearch=game.researchQueue[playerTeam];if(activeResearch){const percent=Math.max(0,Math.min(100,(1-activeResearch.remaining/activeResearch.total)*100)),paused=!game.buildings.some(building=>building.team===playerTeam&&building.type===TECHNOLOGIES[activeResearch.tech].building&&building.hp>0&&building.progress>=1),progress={percent,label:`${paused?'研究暫停（缺少研究設施）':'研發中 '+Math.ceil(activeResearch.remaining)+' 秒'} · 取消返還未完成材料 75%`};const card=actionButton('取消研究','×','取消後返還未完成材料的 75%',false,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'cancel-research'});return}if(game?.cancelResearch(playerTeam)){toast('研究已取消，未完成材料返還 75%');updateHud()}else toast('目前沒有進行中的研究')},progress);card.dataset.cancelResearch='true';grid.append(card)}for(const [tech,s] of Object.entries(TECHNOLOGIES) as Array<[TechId,typeof TECHNOLOGIES[TechId]]>){if(s.faction&&s.faction!==game.factions[playerTeam])continue;const pending=game.researchQueue[playerTeam],isActive=pending?.tech===tech,hasTech=game.hasTech(playerTeam,tech),site=game.buildings.find(building=>building.team===playerTeam&&building.type===s.building&&building.hp>0),blocker=hasTech||isActive?'':researchBlockerSummary({requiredEraName:ERAS[s.era],currentEraName:ERAS[game.era[playerTeam]],eraMet:game.era[playerTeam]>=s.era,researchQueue:pending&&pending.tech!==tech?{name:TECHNOLOGIES[pending.tech].name,remainingSeconds:pending.remaining}:null,facilityName:BUILDING_NAMES[s.building],facility:!site?'missing':site.progress>=1?'ready':'building',resources:(Object.keys(RESOURCE_NAMES) as Resource[]).filter(resource=>s.cost[resource]>0).map(resource=>({name:RESOURCE_NAMES[resource],current:game!.wallets[playerTeam][resource],required:s.cost[resource]})),gameEnded:game.winner!==null||game.draw}),hint=hasTech?'已研發':isActive?`研發中 ${Math.ceil(pending.remaining)} 秒`:blocker||costText(s.cost),ready=!hasTech&&!isActive&&!blocker,progress=isActive?{percent:Math.max(0,Math.min(100,(1-pending.remaining/pending.total)*100)),label:hint}:null;const card=actionButton(s.name,icon('research'),`${s.description} · ${blocker?'':`在${BUILDING_NAMES[s.building]}研究（需${ERAS[s.era]}） · `}${hint}`,!ready,()=>{if(online&&(network.role==='guest'||network.authoritative)){act({kind:'research',tech});return}if(game?.research(tech,playerTeam)){toast(`開始研發：${s.name}`);updateHud()}else toast(game!.researchFailureReason(tech,playerTeam)||'研發未能開始')},progress,hasTech?`「${s.name}」已研發完成。`:blocker);card.dataset.researchTech=tech;const artUrl=game.nuclearEraEnabled?TECHNOLOGY_ART_URLS[tech as keyof typeof TECHNOLOGY_ART_URLS]:undefined;if(artUrl){card.classList.add('technology-art-card');const visual=card.querySelector('.command-visual');if(visual){const image=document.createElement('img');image.src=artUrl;image.alt='';image.decoding='async';visual.replaceChildren(image)}}grid.append(card)}}
  else{const offers:Array<{deal:TradeDeal;name:string;description:string;from:Resource;amount:number;to:Resource;receive:number}>=[{deal:'food-metal',name:'糧換金屬',description:'出售多餘食物，補充金屬',from:'food',amount:180,to:'metal',receive:60},{deal:'wood-energy',name:'木材換能源',description:'出售木材，補充能源',from:'wood',amount:180,to:'fuel',receive:45},{deal:'metal-food',name:'金屬換糧',description:'以金屬換取糧食',from:'metal',amount:70,to:'food',receive:170},{deal:'metal-wood',name:game.mapId==='isles'&&!game.hasTech(playerTeam,'trade')?'群島應急木材採購':'金屬換木材',description:game.mapId==='isles'&&!game.hasTech(playerTeam,'trade')?'未研發區域貿易也可使用的高成本供應': '木材短缺時補充木材，可用於船隻與建築',from:'metal',amount:game.hasTech(playerTeam,'trade')?160:240,to:'wood',receive:game.hasTech(playerTeam,'trade')?100:120},{deal:'food-wood',name:game.hasTech(playerTeam,'trade')?'糧食換木材':'群島食物應急換木材',description:game.hasTech(playerTeam,'trade')?'以食物補充木材，保留金屬供船艦使用':'高成本應急供應，可用食物換木材',from:'food',amount:game.hasTech(playerTeam,'trade')?300:500,to:'wood',receive:100}];for(const offer of offers){const reason=game.tradeFailureReason(offer.deal,playerTeam);const stockFrom=Math.floor(game.wallets[playerTeam][offer.from]),stockTo=Math.floor(game.wallets[playerTeam][offer.to]),tradeTimes=Math.floor(stockFrom/offer.amount);const stockText=`目前${RESOURCE_NAMES[offer.from]} ${stockFrom}、${RESOURCE_NAMES[offer.to]} ${stockTo}`+(tradeTimes>0&&!reason?`，最多可換 ${tradeTimes} 次，換 1 次後${RESOURCE_NAMES[offer.from]}剩 ${stockFrom-offer.amount}、${RESOURCE_NAMES[offer.to]}變 ${stockTo+offer.receive}`:tradeTimes===0?`，還差 ${offer.amount-stockFrom} ${RESOURCE_NAMES[offer.from]}才能換 1 次`:'');const description=`${offer.description} · 支付 ${offer.amount} ${RESOURCE_NAMES[offer.from]}，取得 ${offer.receive} ${RESOURCE_NAMES[offer.to]} · ${stockText}`;grid.append(actionButton(offer.name,icon('market'),(reason?reason+' · '+description:description)+' · Shift+點一次交易 5 次',!!reason,()=>{const wanted=commandShiftClick?5:1;if(online&&(network.role==='guest'||network.authoritative)){const affordable=Math.max(0,Math.min(wanted,Math.floor(game!.wallets[playerTeam][offer.from]/offer.amount)));for(let i=0;i<affordable;i++)act({kind:'trade',deal:offer.deal});toast(affordable?`${offer.name} ×${affordable} 交易已送出（支付 ${affordable*offer.amount} ${RESOURCE_NAMES[offer.from]}，取得 ${affordable*offer.receive} ${RESOURCE_NAMES[offer.to]}）`:(game?.tradeFailureReason(offer.deal,playerTeam)||'交易未能完成'));return}let done=0;while(done<wanted&&game?.trade(offer.deal,playerTeam))done++;if(done){toast(`${offer.name} ×${done} 交易完成（支付 ${done*offer.amount} ${RESOURCE_NAMES[offer.from]}，取得 ${done*offer.receive} ${RESOURCE_NAMES[offer.to]}）`+(done<wanted?'；資源只夠交易 '+done+' 次':''));updateHud();renderCommands()}else toast(game?.tradeFailureReason(offer.deal,playerTeam)||'交易未能完成')},null,reason||undefined))}}
}
function updateHud(renderCommandCards=true){if(!game)return
  updateMatchmakingButton();syncMenuButton()
  // Nuclear art is needed only once a live match reaches New Energy. Keep it
  // out of the homepage and lobby preload, then warm it before Nuclear Era.
  if(game.nuclearEraEnabled&&game.era.some(era=>era>=3)&&!backgroundNuclearArtStarted&&!backgroundArtInFlight)pendingBackgroundArtStart?.(game.factions,game.nuclearEraEnabled)
  // 第 81 輪：資源欄與人口資訊正確化（只改 main.ts，不新增按鈕）。
  // 原本上方資源格只有存量數字與通用說明：看不出幾名拓荒者正在
  // 採集、多少資源還在運送途中、能源靠發電站每秒產多少；能源在
  // 進入現代時代前根本不能採油，說明卻照寫「派拓荒者右鍵採油」。
  // 人口只寫現有／上限，訓練佇列預留的人口不算在現有裡，於是
  // 明明排滿佇列、不能再訓練，人口看起來卻還沒滿。本輪補齊：
  // 每種資源寫採集拓荒者人數、運送中數量，能源寫發電產量與
  // 時代限制，沒人採集時明說；人口寫佇列預留、實際可用名額與
  // 上限組成（基礎＋民居＋主城），快滿／已滿以含佇列計算。
  // 全部本機顯示文字，不改採集、人口與同步格式。
  const resourceHints:Record<Resource,string>={food:'派拓荒者右鍵採集，載滿後會送回主城或前哨。',wood:'派拓荒者砍樹；樹林會隨時間再生。研發區域貿易後可用金屬或食物換木材；群島即使尚未研發，也可用金屬或高成本食物應急換木。',stone:'派拓荒者右鍵採集，載滿後會送回主城或前哨。',metal:'派拓荒者右鍵採集礦脈；深層採礦科技提高金屬與能源採集效率。',fuel:game.era[playerTeam]<2?'能源採集要先進入現代時代，目前還不能採油；先發展經濟與時代。':'派拓荒者右鍵採油；自然燃料節點耗盡後會緩慢回補。也可研發再生能源建造風力發電站，或透過市場補充能源。'}
  const ownWorkersForResources=game.units.filter(unit=>unit.hp>0&&unit.team===playerTeam&&unit.type==='worker'&&unit.shelteredIn===undefined&&unit.embarkedOn===null)
  const windfarmCount=game.buildings.filter(building=>building.team===playerTeam&&building.type==='windfarm'&&building.hp>0&&building.progress>=1).length
  const nuclearPlantCount=game.buildings.filter(building=>building.team===playerTeam&&building.type==='nuclear-plant'&&building.hp>0&&building.progress>=1).length
  const fuelGeneration=windfarmCount*0.4+nuclearPlantCount*1.2
  const r=document.getElementById('resource-hud')!;r.replaceChildren();for(const key of Object.keys(RESOURCE_NAMES) as Resource[]){const el=document.createElement('div'),amount=Math.floor(game.wallets[playerTeam][key]),regrowth=game.naturalResourceRegrowthRate(key);const gatherers=ownWorkersForResources.filter(unit=>unit.harvestId!==null&&game!.nodes.some(node=>node.id===unit.harvestId&&node.type===key)).length;const carrying=Math.floor(ownWorkersForResources.filter(unit=>unit.carryResource===key).reduce((sum,unit)=>sum+unit.carrying,0));const generationText=key==='fuel'&&fuelGeneration>0?`發電產量每秒約 ${fuelGeneration.toFixed(1).replace(/\.0$/,'')}（風力發電站 ${windfarmCount} 座${nuclearPlantCount?`、核電廠 ${nuclearPlantCount} 座`:''}，核爆衝擊區內減半）`:'';const gatherText=key==='fuel'&&game.era[playerTeam]<2?'尚未進入現代時代，不能採油':gatherers?`採集拓荒者 ${gatherers} 名`:(key==='fuel'&&fuelGeneration>0?'目前沒人採油，靠發電站生產':'目前沒人採集，存量不會自己增加');const summary=`${RESOURCE_NAMES[key]} ${amount} · ${gatherText}${carrying?` · 運送中 ${carrying}（送回主城或前哨後入庫）`:''}${generationText?` · ${generationText}`:''}${regrowth?` · 自然節點枯竭後每秒回補 ${regrowth}`:''}`;el.className=`resource-chip ${key}${regrowth?' natural-regrowth':''}`;el.title=`資源欄資訊：${summary}。${resourceHints[key]}按 U 看經濟總覽，Shift+U 選取所有採集中的拓荒者。`;el.setAttribute('role','group');el.setAttribute('aria-label',summary);el.innerHTML=`<span class="resource-visual">${resourceArt(key)}</span><small>${RESOURCE_NAMES[key]}</small><strong>${amount}</strong>`;r.append(el)}
  {const populationEl=document.getElementById('population')!,populationNow=game.population(playerTeam),populationCapNow=game.populationCap(playerTeam);const queuedPopulation=game.buildings.filter(building=>building.team===playerTeam).reduce((sum,building)=>sum+building.queue.reduce((queued,item)=>queued+UNIT[item.type].pop,0),0);const effectivePopulation=populationNow+queuedPopulation;const houseCount=game.buildings.filter(building=>building.team===playerTeam&&building.type==='house'&&building.hp>0&&building.progress>=1).length;const hqCount=game.buildings.filter(building=>building.team===playerTeam&&building.type==='hq'&&building.hp>0&&building.progress>=1).length;const remainingPopulation=populationCapNow-effectivePopulation;populationEl.textContent=`人口 ${populationNow}${queuedPopulation?`+${queuedPopulation}佇列`:''} / ${populationCapNow}`;populationEl.classList.toggle('population-full',effectivePopulation>=populationCapNow);populationEl.classList.toggle('population-near',effectivePopulation<populationCapNow&&remainingPopulation<=2);populationEl.title=`人口資訊：現有 ${populationNow}${queuedPopulation?`，訓練佇列預留 ${queuedPopulation}`:''}，上限 ${populationCapNow}（基礎 14＋完工民居 ${houseCount} 棟×8＋完工主城 ${hqCount} 座×6），還可再排 ${Math.max(0,remainingPopulation)} 人口的部隊。${effectivePopulation>=populationCapNow?'含佇列已滿：建造民居提高上限，否則無法再訓練新部隊。':remainingPopulation<=2?'含佇列快滿了：先建造民居提高上限。':'每棟完工民居提高 8 人上限。'}按 ' 看人口總覽。`;populationEl.setAttribute('aria-label',populationEl.title)}
  {const eraEl=document.getElementById('era-label')!;eraEl.textContent=ERAS[game.era[playerTeam]];eraEl.title=`你的時代：${ERAS[game.era[playerTeam]]}（第 ${game.era[playerTeam]+1}／${ERAS.length} 個時代）；到下方「時代」分頁查看升級條件與解鎖`;eraEl.setAttribute('aria-label',eraEl.title)}
  const nuclearHudStatus=document.getElementById('nuclear-era-hud-status')!
  const nuclearUpgradeBlocker=game.era[playerTeam]===3?game.advanceFailureReason(playerTeam):''
  const nuclearStatus=nuclearEraStatus({enabled:game.nuclearEraEnabled,era:game.era[playerTeam],pendingTarget:game.eraQueue[playerTeam]?.target??null,pendingRemaining:game.eraQueue[playerTeam]?.remaining??null,blocker:nuclearUpgradeBlocker,eras:ERAS,nextEraRequirement:`${costText(ERA_COST[4])}；能源可採集燃料或由風力發電站生產`})
  const nuclearDetails=nuclearStatus.state==='blocked'?nuclearUpgradeBlockerCopy(nuclearUpgradeBlocker):nuclearStatus.details
  renderNuclearEraHud(nuclearHudStatus,document.getElementById('nuclear-era-open') as HTMLButtonElement,nuclearStatus,nuclearDetails)
  const nuclearStockStatus=document.getElementById('nuclear-stock-hud-status')!
  const showNuclearStock=game.nuclearEraEnabled&&game.era[playerTeam]>=4
  nuclearStockStatus.classList.toggle('hidden',!showNuclearStock)
  if(showNuclearStock){
    const nuclearBombQueue=game.nuclearBombQueue[playerTeam],loadedB2Count=game.units.filter(unit=>unit.team===playerTeam&&unit.type==='b2'&&unit.nuclearBombLoaded===true).length+game.buildings.filter(building=>building.team===playerTeam).reduce((count,building)=>count+building.queue.filter(item=>item.type==='b2'&&item.nuclearBombLoaded===true).length,0)
    const hasStrategicNuclearWeapons=game.hasTech(playerTeam,'strategic-nuclear-weapons'),stockSummary=hasStrategicNuclearWeapons?`核彈庫存 ${game.nuclearWarheads[playerTeam]}/9 · 已配置核彈 ${loadedB2Count}`:'核武尚未研發 · 需完成「戰略核武」研究'
    const manufacturingSummary=nuclearBombQueue?` · 製造中 ${Math.ceil(nuclearBombQueue.remaining)} 秒`:''
    nuclearStockStatus.textContent=stockSummary+manufacturingSummary
    nuclearStockStatus.title=hasStrategicNuclearWeapons?'核彈庫存可供 B-2 生產使用；已配置數量包括已裝載及訓練佇列中的 B-2。'+(nuclearBombQueue?` 核彈製造預計 ${Math.ceil(nuclearBombQueue.remaining)} 秒完成。`:''):stockSummary
    nuclearStockStatus.setAttribute('aria-label',nuclearStockStatus.title)
  }
  {const timeEl=document.getElementById('time-label')!,totalSeconds=Math.floor(game.time),hours=Math.floor(totalSeconds/3600),minutes=Math.floor(totalSeconds%3600/60),seconds=totalSeconds%60;timeEl.textContent=hours?`${hours}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`:`${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;timeEl.title=`對局時間 ${hours?`${hours} 小時 `:''}${minutes} 分 ${seconds} 秒`;timeEl.setAttribute('aria-label',timeEl.title)}
  const selected=[...game.units,...game.buildings].filter(v=>game!.selected.has(v.id))
  document.getElementById('clear-selection')!.classList.toggle('hidden',!touchControls||selected.length===0)
  updateCommandContext(selected)
  document.getElementById('selection-name')!.textContent=selected.length===0?'未選取':selected.length>1?`已選取 ${selected.length} 個單位`:('queue'in selected[0]?BUILDING_NAMES[selected[0].type as BuildingType]:UNIT_NAMES[selected[0].type as UnitType])
  const selectedWorker=selected.length===1&&'carrying'in selected[0]&&selected[0].type==='worker'?selected[0]:null
  const selectedWorkerResource=selectedWorker?.harvestId===null?undefined:game.nodes.find(node=>node.id===selectedWorker?.harvestId)
  const selectedWorkerRegion=selectedWorkerResource?landRegionAt(game.mapId,selectedWorkerResource.x,selectedWorkerResource.y):selectedWorker?landRegionAt(game.mapId,selectedWorker.x,selectedWorker.y):-1
  const workerWithoutIslandDepot=selectedWorker&&game.mapId==='isles'&&(selectedWorker.carrying>0||selectedWorker.harvestId!==null)&&!game.buildings.some(building=>building.team===selectedWorker.team&&building.progress>=1&&(building.type==='hq'||building.type==='outpost')&&landRegionAt(game!.mapId,building.x,building.y)===selectedWorkerRegion)
  const selectedB2=selected.length===1&&'carrying'in selected[0]&&selected[0].type==='b2'?selected[0]:null
  const selectedFlightUnit=selected.length===1&&'carrying'in selected[0]&&['aircraft','interceptor','bomber','b2','carrier-plane'].includes(selected[0].type)?selected[0]:null
  const flightStatus=selectedFlightUnit?(selectedFlightUnit.type==='carrier-plane'&&selectedFlightUnit.carrierState==='returning'?'返艦整補中':selectedFlightUnit.airServiceRemaining!==undefined?`機場整補 ${Math.ceil(selectedFlightUnit.airServiceRemaining)} 秒`:selectedFlightUnit.airReturning?game.buildings.some(building=>building.team===selectedFlightUnit.team&&building.type==='airfield'&&building.hp>0&&building.progress>=1)?'返航中':'等待可用機場':`續航 ${Math.ceil(selectedFlightUnit.airFlightRemaining??AIR_SORTIE_SECONDS[selectedFlightUnit.type]??0)} 秒`):''
  const selectedCarrier=selected.length===1&&'carrying'in selected[0]&&selected[0].type==='carrier'?selected[0]:null
  const carrierWingStatus=selectedCarrier?`艦載機 待命 ${selectedCarrier.carrierWingReady??0}／出擊 ${game.units.filter(unit=>unit.type==='carrier-plane'&&unit.carrierId===selectedCarrier.id).length}／整補 ${selectedCarrier.carrierWingServicing?.length??0}`:''
  const selectedRepairMech=selected.length===1&&'carrying'in selected[0]&&selected[0].type==='giant-mech'&&selected[0].repairBuildingId!==undefined?selected[0]:null
  const repairYard=selectedRepairMech?game.buildings.find(building=>building.id===selectedRepairMech.repairBuildingId&&building.hp>0&&building.progress>=1):undefined
  const repairStatus=selectedRepairMech?repairYard?`${Math.hypot(selectedRepairMech.x-repairYard.x,selectedRepairMech.y-repairYard.y)<=BUILDING['mech-yard'].radius+70?'工坊維修中':'正返回工坊'} · 約 ${Math.ceil((selectedRepairMech.maxHp-selectedRepairMech.hp)/MECH_REPAIR_RATE)} 秒`:'等待可用機甲工坊':''
  const selectedDemolitionUnit=selected.length===1&&'carrying'in selected[0]&&selected[0].demolishTarget?selected[0]:null
  const demolitionTargetId=selectedDemolitionUnit?.targetId??selectedDemolitionUnit?.airReturnTargetId
  const demolitionTarget=demolitionTargetId?game.buildings.find(building=>building.id===demolitionTargetId):undefined
  const demolitionProgress=demolitionTarget?Math.max(0,Math.min(100,(demolitionTarget.demolishWork??Math.max(0,(demolitionTarget.demolishStartHp??demolitionTarget.maxHp)-demolitionTarget.hp))/(demolitionTarget.demolishStartHp??demolitionTarget.maxHp)*100)):null
  const demolitionStatus=selectedDemolitionUnit?demolitionTarget?` · ${selectedDemolitionUnit.airReturning?'返航整補後拆除':Math.hypot(selectedDemolitionUnit.x-demolitionTarget.x,selectedDemolitionUnit.y-demolitionTarget.y)<=BUILDING[demolitionTarget.type].radius+UNIT[selectedDemolitionUnit.type].range?'正在拆除':'前往拆除'}${BUILDING_NAMES[demolitionTarget.type]} · 拆除進度 ${Math.floor(demolitionProgress??0)}% · 剩餘耐久 ${Math.ceil(demolitionTarget.hp)}`:' · 拆除目標已摧毀或失效':''
  if(!selectedB2?.nuclearBombLoaded||selectedB2.nuclearCountdown!==undefined)nuclearStrikePending=false
  canvas.classList.toggle('nuclear-aiming',nuclearStrikePending)
  document.getElementById('b2-aim-marker')!.classList.toggle('hidden',!nuclearStrikePending)
  const nuclearTargetButton=document.getElementById('b2-nuclear-target') as HTMLButtonElement
  const takeoffButton=document.getElementById('b2-takeoff') as HTMLButtonElement
  takeoffButton.classList.toggle('hidden',!selectedB2||selectedB2.airParked!==true)
  takeoffButton.disabled=!selectedB2||selectedB2.airParked!==true
  nuclearTargetButton.classList.toggle('hidden',!selectedB2?.nuclearBombLoaded||selectedB2.nuclearCountdown!==undefined)
  nuclearTargetButton.disabled=!selectedB2||selectedB2.airParked===true||!selectedB2.nuclearBombLoaded||selectedB2.nuclearCountdown!==undefined
  nuclearTargetButton.textContent=nuclearStrikePending?'取消核打擊':'核打擊'
  nuclearTargetButton.title=nuclearStrikePending?'左鍵點地面指定核彈爆心；右鍵仍是飛行航點；按鈕或 Esc 可取消':'開啟後左鍵點地面指定核彈爆心；右鍵仍是飛行航點'
  nuclearTargetButton.setAttribute('aria-pressed',String(nuclearStrikePending))
  const b2TargetEntity=selectedB2?.targetId?game.units.find(unit=>unit.id===selectedB2.targetId)??game.buildings.find(building=>building.id===selectedB2.targetId):undefined
  const b2AimPoint=selectedB2?.nuclearAim??b2TargetEntity??selectedB2?.target
  const b2TargetName=b2TargetEntity?('queue'in b2TargetEntity?BUILDING_NAMES[b2TargetEntity.type]:UNIT_NAMES[b2TargetEntity.type]):selectedB2?.targetId?'目標已消失':b2AimPoint?`座標 ${Math.round(b2AimPoint.x)}, ${Math.round(b2AimPoint.y)}`:'未指定'
  const b2TargetDistance=selectedB2&&b2AimPoint?Math.round(Math.hypot(selectedB2.x-b2AimPoint.x,selectedB2.y-b2AimPoint.y)):null
  const b2CountdownPercent=selectedB2?.nuclearCountdown===undefined?null:Math.max(0,Math.min(100,(NUCLEAR_COUNTDOWN_SECONDS-selectedB2.nuclearCountdown)/NUCLEAR_COUNTDOWN_SECONDS*100))
  const b2MissionHint=selectedB2?(selectedB2.airParked?'停在機場旁；先按「起飛」，再指定核打擊地點':selectedB2.nuclearCountdown!==undefined?`投彈倒數 ${Math.ceil(selectedB2.nuclearCountdown)} 秒`:nuclearStrikePending?`${touchControls?'核打擊模式：點地面':'核打擊模式：左鍵點地面'}選爆心（不必選建築）${touchControls?'':'；右鍵仍是飛行航點'}· Esc取消`:selectedB2.nuclearBombLoaded?touchControls?'點地面飛行；按「核打擊」後點地面指定爆心':'右鍵指定飛行航點；按「核打擊」後左鍵指定爆心':game.nuclearWarheads[playerTeam]>0?'正返航補彈':game.nuclearBombQueue[playerTeam]?'核彈製造中，完成後自動補彈':'沒有核彈庫存，請先製造核彈'):''
  const construction=selectedWorker?.buildingId===undefined?null:game.buildings.find(building=>building.id===selectedWorker.buildingId)
  const unfinishedSelection=selected.length===1&&'queue'in selected[0]&&selected[0].progress<1?selected[0]:null
  const constructionHelp=unfinishedSelection?`${constructionStatusText(unfinishedSelection)} · `:''
  const selectedAirCombatHint=selected.length===1&&'carrying'in selected[0]&&(['worker','infantry','cavalry'] as UnitType[]).includes(selected[0].type)?' · 不能攻擊空軍':''
  const selectionComposition=selected.length>1?Object.entries(selected.reduce<Record<string,number>>((counts,item)=>{const name='queue'in item?BUILDING_NAMES[item.type as BuildingType]:UNIT_NAMES[item.type as UnitType];counts[name]=(counts[name]??0)+1;return counts},{})).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([name,count])=>`${name}×${count}`).join('、')+(new Set(selected.map(item=>'queue'in item?BUILDING_NAMES[item.type as BuildingType]:UNIT_NAMES[item.type as UnitType])).size>4?' 等':'')+' · ':''
  const selectionDetail=selected.length===1?`${constructionHelp}${construction?`正在建造${BUILDING_NAMES[construction.type]} · 完工後仍會保留選取 · `:''}耐久 ${Math.ceil(selected[0].hp)} / ${Math.ceil(selected[0].maxHp)}${selectedAirCombatHint}${selected[0].type==='transport'?` · 載員 ${game.units.filter(u=>u.embarkedOn===selected[0].id).length}/4`:''}${selectedFlightUnit?` · ${flightStatus}`:''}${selectedCarrier?` · ${carrierWingStatus}`:''}${selectedRepairMech?` · ${repairStatus}`:''}${demolitionStatus}${selectedB2?` · ${selectedB2.nuclearBombLoaded?'已裝載核彈':'未裝載核彈'} · ${b2MissionHint} · 目標 ${b2TargetName}${b2TargetDistance===null?'':` · 距離 ${b2TargetDistance}`} · 核轟炸射程 ${UNIT.b2.range}`:''}${'carrying'in selected[0]&&selected[0].carrying>0?` · 運送${RESOURCE_NAMES[selected[0].carryResource!] } ${Math.floor(selected[0].carrying)}`:''}${workerWithoutIslandDepot?' · 此島尚無完工主城／前哨，拓荒者不能在此存放資源':''}${touchControls?' · 點地面下令；按「取消選取」解除':''}`:selected.length>1?selectionComposition+(touchControls?'點地面下令；按「取消選取」解除':'右鍵移動／攻擊 · Shift+右鍵攻擊移動 · Ctrl／⌘+數字設定編隊 · Shift+數字加入編隊'):'未選取：左鍵點我方單位或拖曳框選；選取後右鍵下令'
  document.getElementById('selection-detail')!.textContent=selectionDetail+(selected.some(unit=>'attackMove'in unit&&unit.attackMove)?' · 攻擊移動中':selected.some(unit=>'patrol'in unit&&unit.patrol)?' · 巡邏中':selected.some(unit=>'guardPoint'in unit&&unit.guardPoint)?' · 守衛中':'')
  const selectedCombatUnits=selected.filter((value):value is UnitState=>'carrying'in value&&value.type!=='worker'&&value.type!=='transport')
  const selectedDemolishUnits=selected.filter((value):value is UnitState=>'carrying'in value&&value.type!=='transport')
  const behaviorControls=document.getElementById('behavior-controls')!
  behaviorControls.classList.toggle('hidden',selectedCombatUnits.length===0&&selectedDemolishUnits.length===0)
  behaviorControls.querySelectorAll<HTMLButtonElement>('[data-behavior]').forEach(button=>{button.hidden=selectedCombatUnits.length===0;button.classList.toggle('active',selectedCombatUnits.length>0&&selectedCombatUnits.every(unit=>(unit.behavior??'attack')===button.dataset.behavior));button.setAttribute('aria-pressed',String(button.classList.contains('active')))})
  behaviorControls.querySelector<HTMLButtonElement>('[data-demolish-mode]')!.hidden=selectedDemolishUnits.length===0
  // 第 83 輪：行為按鈕寫目前人數與混合狀態（見 updateCommandContext 說明）。
  {
    const behaviorInfo:Record<string,string>={attack:'主動搜尋並追擊附近敵軍（快捷鍵 Shift+H）',defense:'停止移動、守住目前位置，只在防區內接敵（快捷鍵 H）',patrol:'開啟巡邏模式後右鍵指定路線終點，部隊在兩端之間來回巡邏（快捷鍵 P）'}
    const behaviorNames:Record<string,string>={attack:'攻擊',defense:'防禦',patrol:'巡邏'}
    const behaviorCounts:Record<string,number>={attack:0,defense:0,patrol:0}
    for(const unit of selectedCombatUnits)behaviorCounts[unit.patrol?'patrol':(unit.behavior??'attack')==='defense'?'defense':'attack']++
    const patrolling=selectedCombatUnits.filter(unit=>unit.patrol).length
    const guarding=selectedCombatUnits.filter(unit=>unit.guardPoint).length
    behaviorControls.querySelectorAll<HTMLButtonElement>('[data-behavior]').forEach(button=>{
      const name=button.dataset.behavior??'',count=behaviorCounts[name]??0,total=selectedCombatUnits.length
      const state=total===0?'目前沒有選取作戰部隊':count===total?`選取的 ${total} 名作戰部隊目前全部是${behaviorNames[name]}狀態`:count>0?`選取的 ${total} 名作戰部隊中有 ${count} 名是${behaviorNames[name]}狀態（混合狀態，按下後全部改為${behaviorNames[name]}）`:`選取的 ${total} 名作戰部隊目前沒有${behaviorNames[name]}狀態的（按下後全部改為${behaviorNames[name]}）`
      const extra=name==='patrol'&&patrolCommandPending?'巡邏模式已開啟：右鍵指定路線終點，Esc 取消。':name==='patrol'&&patrolling?`其中 ${patrolling} 名正在巡邏路線來回。`:name==='defense'&&guarding?`其中 ${guarding} 名守衛指定位置（按 G 指定防守位置）。`:''
      const text=`${behaviorNames[name]}：${behaviorInfo[name]??''}。${state}。${extra}`
      if(button.title!==text){button.title=text;button.setAttribute('aria-label',text)}
    })
    const demolishButton=behaviorControls.querySelector<HTMLButtonElement>('[data-demolish-mode]')!
    const demolishing=selectedDemolishUnits.filter(unit=>unit.demolishTarget).length
    const ceasefire=game.isCeasefireActive()
    const demolishText=ceasefire?`拆除：停戰期間不能拆除建築，等停戰結束後再用。選取的 ${selectedDemolishUnits.length} 名單位可拆除己方建築，主城不能拆除。`:demolishCommandPending?`拆除模式已開啟：右鍵點選一座己方建築，主城不能拆除；Esc 取消。選取的 ${selectedDemolishUnits.length} 名單位會前往拆除。`:`拆除：開啟拆除模式後右鍵點選一座己方建築，選取的 ${selectedDemolishUnits.length} 名單位（拓荒者或作戰部隊）會前往拆除；主城不能拆除。${demolishing?`其中 ${demolishing} 名正在拆除或前往拆除。`:''}`
    if(demolishButton.title!==demolishText){demolishButton.title=demolishText;demolishButton.setAttribute('aria-label',demolishText)}
    const clearButton=document.getElementById('clear-selection') as HTMLButtonElement|null
    if(clearButton){const clearText=selected.length?`取消選取：清掉目前選取的 ${selected.length} 個單位／建築，不會下達移動命令，已下達的命令照常執行。`:'取消選取：目前沒有選取任何單位／建築。';if(clearButton.title!==clearText){clearButton.title=clearText;clearButton.setAttribute('aria-label',clearText)}}
  }
  syncCommandModeUi()
  const selectedBuilding=selected.length===1&&'queue'in selected[0]?selected[0]:null
  if(selectedBuilding)document.getElementById('selection-detail')!.textContent+=buildingSelectionStatus(selectedBuilding)
  const selectedUnit=selected.length===1&&'carrying'in selected[0]?selected[0]:null
  if(selectedUnit)document.getElementById('selection-detail')!.textContent+=unitSelectionStatus(selectedUnit)
  const queued=selectedBuilding?.queue[0]
  const queuePercent=queued?Math.max(0,Math.min(100,(1-queued.remaining/TRAIN_TIME[queued.type])*100)):0
  if(selectedBuilding&&queued){const b=selectedBuilding as typeof selectedBuilding&{queue:Array<{type:UnitType;remaining:number}>};document.getElementById('selection-detail')!.textContent+=` · 訓練中：${UNIT_NAMES[b.queue[0].type]} ${Math.floor(queuePercent)}%，剩 ${Math.ceil(b.queue[0].remaining)} 秒${b.queue.length>1?` · 佇列共 ${b.queue.length} 名（${trainingQueueComposition(b)}），全部約 ${trainingQueueTotalEta(b)} 秒完成`:''}`}
  const demolitionWorkPercent=demolitionProgress
  const selectionBars=selected.length===1?selectionBarMarkup({healthPercent:selected[0].hp/selected[0].maxHp*100,trainingPercent:queued?queuePercent:null,demolitionPercent:demolitionTarget?demolitionWorkPercent:null,b2CountdownPercent}):''
  document.getElementById('selection-bars')!.innerHTML=selectionBars
  // 第 80 輪：戰況欄資訊正確化（只改 main.ts，不新增按鈕）。
  // 原本戰況欄把本機狀態裡的敵方單位總數與敵方時代直接寫出來：
  // 房主／單人看到全圖敵軍總數與真實時代（洩漏迷霧情報），線上
  // 訪客的快照卻把敵方時代歸零、只留看得到的單位與建築，於是
  // 訪客永遠看到敵方「拓荒時代」、敵方主城存活數也只剩看得到的，
  // 兩邊數字不一致又沒寫明。改為兩邊都只算目前看得到的敵人，
  // 敵方時代用看得到的單位／建築推估「至少到哪個時代」，自己與
  // 聯盟單位分開算，作戰單位與拓荒者分開寫，主城存活與自己
  // 主城耐久寫明。全部本機顯示文字，不改平衡與同步格式。
  {
    const battleInfoEl=document.getElementById('battle-info')!
    const ownUnits=game.units.filter(unit=>unit.hp>0&&unit.team===playerTeam)
    const ownCombat=ownUnits.filter(unit=>unit.type!=='worker'&&unit.type!=='priest').length
    const ownWorkers=ownUnits.filter(unit=>unit.type==='worker').length
    const allyUnits=game.units.filter(unit=>unit.hp>0&&unit.team!==playerTeam&&game!.isAlly(unit.team,playerTeam)).length
    const visibleEnemyUnits=game.units.filter(unit=>unit.hp>0&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&!game!.isAlly(unit.team,playerTeam)&&game!.isVisible(playerTeam,unit))
    const visibleEnemyCombat=visibleEnemyUnits.filter(unit=>unit.type!=='worker'&&unit.type!=='priest').length
    const visibleEnemyWorkers=visibleEnemyUnits.filter(unit=>unit.type==='worker').length
    const visibleEnemyBuildings=game.buildings.filter(building=>building.hp>0&&!game!.isAlly(building.team,playerTeam)&&game!.isVisible(playerTeam,building))
    const allyHqAlive=game.buildings.filter(building=>building.type==='hq'&&building.hp>0&&game!.isAlly(building.team,playerTeam)).length
    const visibleEnemyHq=visibleEnemyBuildings.filter(building=>building.type==='hq').length
    const ownHqBuilding=game.buildings.find(building=>building.type==='hq'&&building.team===playerTeam&&building.hp>0)
    const ownHqText=ownHqBuilding?`自己主城耐久 ${Math.ceil(ownHqBuilding.hp/ownHqBuilding.maxHp*100)}%`:'自己主城已倒下，靠聯盟主城存續'
    const inferredEnemyEra=Math.max(-1,...visibleEnemyUnits.map(unit=>UNIT[unit.type].era),...visibleEnemyBuildings.map(building=>BUILDING[building.type].era))
    const enemyEraText=inferredEnemyEra<0?'敵方時代情報不足（目前看不到敵方單位或建築，派部隊偵查）':`依看得到的敵方單位／建築，敵方至少已到${ERAS[inferredEnemyEra]}`
    const battleInfoText=game.draw?'各聯盟主城同時失守，戰局平手。':game.didWin(playerTeam)?'勝利！敵方聯盟主城已全部倒下。':game.winner!==null?'戰敗。我方聯盟主城已全部倒下。':`目標：摧毀所有敵方聯盟主城（我方聯盟主城存活 ${allyHqAlive} 座，${ownHqText}；目前看得到敵方主城 ${visibleEnemyHq} 座，迷霧中可能還有） · 地圖 ${MAPS[game.mapId].name} · 自己作戰單位 ${ownCombat}、拓荒者 ${ownWorkers}${allyUnits?` · 聯盟其他單位 ${allyUnits}`:''} · 目前看得到敵方作戰單位 ${visibleEnemyCombat}、拓荒者 ${visibleEnemyWorkers}（迷霧中可能還有） · ${enemyEraText}`
    battleInfoEl.textContent=battleInfoText
    battleInfoEl.title=`戰況欄資訊：${battleInfoText}。敵方數字只算目前看得到的，房主與訪客看到的一致；按 Alt+5 看敵情總覽，Alt+4 逐一查看看得到的敵軍。`
    battleInfoEl.setAttribute('aria-label',battleInfoEl.title)
    const battleInfoToggle=document.getElementById('battle-info-toggle') as HTMLButtonElement|null
    if(battleInfoToggle){const open=battleInfoToggle.getAttribute('aria-expanded')==='true';battleInfoToggle.title=open?'收起戰況欄（目標、主城存活與目前看得到的敵軍）':'顯示戰況欄（目標、主城存活與目前看得到的敵軍）';battleInfoToggle.setAttribute('aria-label',battleInfoToggle.title)}
  }
  revealBattleResultIfReady()
  if(tutorialActive){const complete=tutorialStepComplete(game,tutorialIndex,tutorialInitialInfantry,0);if(complete&&!tutorialStepDone){tutorialStepDone=true;renderTutorial()}}
  if(renderCommandCards)renderCommands();else refreshCommandProgress()
}

function eventPoint(e:MouseEvent):Point{return renderer.toWorld(e.clientX,e.clientY)}
// 第 20 輪：小地圖下令。右鍵點小地圖時，命令位置換算成小地圖對應的世界座標，
// 不再用小地圖底下主畫面的座標（原本部隊會跑去畫面左下角附近）。
function minimapWorldPoint(x:number,y:number):Point{const r=renderer.minimapRect();return{x:Math.max(0,Math.min(1,(x-r.x)/r.w))*WORLD.width,y:Math.max(0,Math.min(1,(y-r.y)/r.h))*WORLD.height}}
function touchPoint(touch:Touch){return screenPoint(touch.clientX,touch.clientY)}
// 第 23 輪：連續建造。Shift+左鍵放置後保持建造模式（牆線接續起點），
// 不必每蓋一棟就回指令區重選卡片；線上被拒時也保留模式可換位置重試。
function runBuildAt(x:number,y:number,keep=false){
  if(!game||!buildMode)return false
  const type=buildMode,p=renderer.toWorld(x,y),workerIds=[...game.selected]
  if(type==='wall'||type==='gate'){
    if(!wallLineStart){wallLineStart=p;renderer.buildLineAnchor=p;toast(`牆線起點已標定，請點選${BUILDING_NAMES[type]}終點${keep?'（Shift+點終點可接續拉下一段）':''}；右鍵可取消`);syncCommandModeUi();return true}
    const start=wallLineStart;wallLineStart=null;renderer.buildLineAnchor=null
    const length=Math.hypot(p.x-start.x,p.y-start.y),{steps,segments}=wallLineSegments(type,length)
    let placed=0,joined=0,failedReason=''
    for(let index=0;index<segments;index++){
      const ratio=steps===0?0:index/steps,sx=start.x+(p.x-start.x)*ratio,sy=start.y+(p.y-start.y)*ratio
      // v1.765（A-13）：段位落在既有己方牆／門上即視為已銜接——轉角／分叉的接點本就有一段牆，
      // 跳過不扣費、整條線續建到底；舊行為在此 break，從既有牆段起筆拉轉角／分叉會整條 0 段。
      // 敵方牆段或非牆建築仍照舊擋下（多人權威端本就逐段獨立處理，線上行為一致）。
      if(game.fortificationJoined(type,sx,sy,playerTeam)){joined++;continue}
      if(online&&(network.role==='guest'||network.authoritative)){act({kind:'build',building:type,x:sx,y:sy,ids:workerIds});placed++;continue}
      const reason=game.buildFailureReason(type,sx,sy,playerTeam,workerIds)
      if(reason||!game.build(type,sx,sy,playerTeam,workerIds)){failedReason=reason||'資源或工地狀態已改變';break}
      placed++
    }
    const chained=keep&&(placed>0||joined>0)&&!failedReason
    if(chained){wallLineStart=p;renderer.buildLineAnchor=p}else if(!keep){buildMode=null;renderer.buildGhost=null;renderer.buildLineAnchor=null}else renderer.buildLineAnchor=null
    toast((placed?`已下令沿線建造 ${placed} 段${BUILDING_NAMES[type]}${failedReason?`；其餘未能配置：${failedReason}`:''}`:failedReason||(joined?`沿線已有${BUILDING_NAMES[type]}，無需新增牆段`:'沒有可建造的牆段'))+(chained?'；已接續起點，可繼續點下一段終點，右鍵或 Esc 結束':keep?'；建造模式保留，可重新點起點，右鍵或 Esc 結束':''))
    syncCommandModeUi()
    updateHud();return true
  }
  if(online&&(network.role==='guest'||network.authoritative)){act({kind:'build',building:type,x:p.x,y:p.y,ids:workerIds},(ok,message)=>{if(!ok&&!buildMode){buildMode=type;renderer.buildGhost=type;syncCommandModeUi();toast(`${message}；建造模式保留，可換位置再點，右鍵或 Esc 取消`)}});toast(`已送出${BUILDING_NAMES[type]}建造命令${keep?'；Shift 連續建造中，可繼續點位置，右鍵或 Esc 結束':''}`);if(!keep){buildMode=null;renderer.buildGhost=null;renderer.buildLineAnchor=null}syncCommandModeUi();return true}
  const reason=game.buildFailureReason(type,p.x,p.y,playerTeam,workerIds)
  if(game.build(type,p.x,p.y,playerTeam,workerIds)){toast(`${BUILDING_NAMES[type]}已下令；拓荒者正前往工地${keep?'；Shift 連續建造中，可繼續點位置，右鍵或 Esc 結束':''}`);if(!keep){buildMode=null;renderer.buildGhost=null;renderer.buildLineAnchor=null}}else toast(`${reason||'建造失敗，請檢查位置與條件'}；建造模式保留，可換位置再點，右鍵或 Esc 取消`)
  syncCommandModeUi()
  updateHud();return true
}
function issueNuclearGroundStrike(point:Point){if(!game)return false;const bomber=game.units.find(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.type==='b2'&&unit.nuclearBombLoaded&&unit.nuclearCountdown===undefined);if(!bomber)return false;const ids=[bomber.id],action={kind:'command',x:point.x,y:point.y,ids,mode:'nuclear-strike'};if(online&&(network.role==='guest'||network.authoritative)){act(action,accepted=>{if(accepted){feedbackAtDestination(point.x,point.y,'nuclear-strike');movementFeedbackForSelected(ids)}});nuclearStrikePending=false;updateHud();return true}const ok=game.command(point.x,point.y,playerTeam,ids,'nuclear-strike');if(ok){feedbackAtDestination(point.x,point.y,'nuclear-strike');movementFeedbackForSelected(ids)}nuclearStrikePending=false;toast(ok?'B-2 核打擊航線已下達；進入射程後開始警報倒數':'核打擊未能下達：請選擇可抵達的落點');updateHud();return true}
function issueNuclearStrikeFromScreen(x:number,y:number){if(renderer.minimapContains(x,y)){toast('請在主戰場指定核打擊落點；瞄準時小地圖不接受落點');return}issueNuclearGroundStrike(renderer.toWorld(x,y))}
function runTouchTap(x:number,y:number){
  if(renderer.nuclearObserverContains(x,y))return
  if(!game||paused||replayMode||game.winner!==null||game.draw)return
  if(nuclearStrikePending){issueNuclearStrikeFromScreen(x,y);return}
  if(renderer.minimapClick(x,y))return
  if(buildMode){runBuildAt(x,y);return}
  const p=renderer.toWorld(x,y),selectedUnits=game.units.filter(unit=>game!.selected.has(unit.id)),selectedBuildings=game.buildings.filter(building=>game!.selected.has(building.id))
  const hitUnit=game.selectableUnitAt(p.x,p.y,playerTeam)
  const hitSelectedUnit=Boolean(hitUnit&&game.selected.has(hitUnit.id))
  if(hitUnit&&!hitSelectedUnit){const now=performance.now();if(lastTouchTap&&now-lastTouchTap.time<360&&Math.hypot(x-lastTouchTap.x,y-lastTouchTap.y)<24){const count=game.selectSameTypeVisible(p.x,p.y,playerTeam,renderer.worldViewportBounds());if(count)toast(`已全選畫面內可見的同兵種：${count} 個`);lastTouchTap=null}else{game.select(p.x,p.y,false,playerTeam);lastTouchTap={x,y,time:now}}updateHud();return}
  if(hitSelectedUnit&&lastTouchTap&&performance.now()-lastTouchTap.time<360&&Math.hypot(x-lastTouchTap.x,y-lastTouchTap.y)<24){const count=game.selectSameTypeVisible(p.x,p.y,playerTeam,renderer.worldViewportBounds());if(count)toast(`已全選畫面內可見的同兵種：${count} 個`);lastTouchTap=null;updateHud();return}
  lastTouchTap=null
  if(selectedUnits.length){const shelter=game.buildings.find(building=>building.team===playerTeam&&building.type==='shelter'&&building.progress>=1&&Math.hypot(building.x-p.x,building.y-p.y)<BUILDING.shelter.radius+24),workers=selectedUnits.filter(unit=>unit.type==='worker'&&unit.buildingId===undefined);if(shelter&&workers.length){const action={kind:'shelter',buildingId:shelter.id,ids:workers.map(unit=>unit.id),enter:true};if(online&&(network.role==='guest'||network.authoritative))act(action);else if(game.shelterWorkers(shelter.id,action.ids,playerTeam))toast(`已命令 ${workers.length} 名拓荒者進入防空洞`);else toast('進入失敗：請確認人數、容量與人員狀態');updateHud();return}const mode=demolishCommandPending?'demolish':patrolCommandPending?'patrol':guardCommandPending?'guard':tutorialAttackMovePending?'attack-move':'move';patrolCommandPending=false;guardCommandPending=false;demolishCommandPending=false;tutorialAttackMovePending=false;if(mode==='demolish'&&game.isCeasefireActive()){toast('停戰期間不能拆除建築。');updateHud();return}const wasDemolishing=selectedUnits.some(unit=>unit.demolishTarget);feedbackAtDestination(p.x,p.y,mode);const ok=online&&(network.role==='guest'||network.authoritative)?(act({kind:'command',x:p.x,y:p.y,ids:[...game.selected],mode}),true):game.command(p.x,p.y,playerTeam,undefined,mode);if(ok)movementFeedbackForSelected();toast(ok?wasDemolishing&&mode!=='demolish'?`已取消拆除；${actionLabel({kind:'command',mode})}已下達`:`${actionLabel({kind:'command',mode})}已下達`:'操作未完成：請確認目標、時代與單位狀態。');updateHud();return}
  if(selectedBuildings.length){const ids=selectedBuildings.map(value=>value.id);feedbackAtDestination(p.x,p.y,'rally');const ok=online&&(network.role==='guest'||network.authoritative)?(act({kind:'command',x:p.x,y:p.y,ids,mode:'rally'}),true):game.command(p.x,p.y,playerTeam,ids,'rally');toast(ok?'已設定生產集合點':'無法設定集合點：請選取可生產的建築。');updateHud();return}
  game.select(p.x,p.y,false,playerTeam);updateHud()
}
canvas.addEventListener('touchstart',event=>{event.preventDefault();const touches=Array.from(event.touches);if(touches.length===1){const p=touchPoint(touches[0]);if(renderer.nuclearObserverContains(p.x,p.y)){touchGesture=null;pinchState=null;return}const minimap=!!game&&!paused&&!replayMode&&game.winner===null&&!game.draw&&renderer.minimapContains(p.x,p.y);if(nuclearStrikePending){const marker=document.getElementById('b2-aim-marker')!;marker.style.left=`${p.x}px`;marker.style.top=`${p.y}px`}touchGesture={...p,lastX:p.x,lastY:p.y,moved:false,minimap};if(minimap&&!nuclearStrikePending)renderer.minimapPanTo(p.x,p.y);pinchState=null}else if(touches.length>=2){const points=[touchPoint(touches[0]),touchPoint(touches[1])];if(points.some(point=>renderer.nuclearObserverContains(point.x,point.y))){touchGesture=null;pinchState=null;return}touchGesture=null;pinchState=createPinchState(points[0],points[1])}},{passive:false})
canvas.addEventListener('touchmove',event=>{event.preventDefault();const touches=Array.from(event.touches);if(touches.length>=2){const next=createPinchState(touchPoint(touches[0]),touchPoint(touches[1]));if(pinchState){const update=pinchUpdate(pinchState,next);renderer.zoomAt(update.zoomRatio,next.midpoint.x,next.midpoint.y);renderer.pan(update.pan.x,update.pan.y)}pinchState=next;touchGesture=null;return}if(touches.length===1&&touchGesture){const p=touchPoint(touches[0]);if(touchExceededTapThreshold(touchGesture,p))touchGesture.moved=true;if(touchGesture.minimap){if(!nuclearStrikePending)renderer.minimapPanTo(p.x,p.y)}else if(touchGesture.moved){const delta=touchPanDelta({x:touchGesture.lastX,y:touchGesture.lastY},p);renderer.pan(delta.x,delta.y)}touchGesture.lastX=p.x;touchGesture.lastY=p.y}},{passive:false})
canvas.addEventListener('touchend',event=>{event.preventDefault();if(event.touches.length===0){if(touchGesture&&!touchGesture.moved)runTouchTap(touchGesture.x,touchGesture.y);touchGesture=null;pinchState=null}else if(event.touches.length===1){const p=touchPoint(event.touches[0]);touchGesture={...p,lastX:p.x,lastY:p.y,moved:true,minimap:false};pinchState=null}},{passive:false})
canvas.addEventListener('touchcancel',()=>{touchGesture=null;pinchState=null})
canvas.addEventListener('mousedown',e=>{if(renderer.nuclearObserverContains(e.clientX,e.clientY)){e.preventDefault();return}if(e.button===1||e.button===2){panButton=e.button;panLast={x:e.clientX,y:e.clientY};panOrigin=panLast;panMoved=false;canvas.classList.add('is-panning');if(e.button===1)e.preventDefault();return}if(!game||paused||game.winner!==null||game.draw)return;if(e.button===0){if(nuclearStrikePending){issueNuclearStrikeFromScreen(e.clientX,e.clientY);return}if(renderer.minimapContains(e.clientX,e.clientY)){minimapPanning=true;renderer.minimapPanTo(e.clientX,e.clientY);if(buildMode)toast('已移動鏡頭；建造模式還在，請在主戰場點位置建造');return}const p=eventPoint(e);if(buildMode){runBuildAt(e.clientX,e.clientY,e.shiftKey);return}dragging=p;dragScreenStart={x:e.clientX,y:e.clientY};renderer.drag={a:p,b:p}}})
canvas.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault()})
window.addEventListener('mousemove',e=>{edgePointer={x:e.clientX,y:e.clientY};pointerOnWorld=e.target===canvas;if(nuclearStrikePending&&canvas.contains(e.target as Node)){const marker=document.getElementById('b2-aim-marker')!;marker.style.left=`${e.clientX}px`;marker.style.top=`${e.clientY}px`}if(minimapPanning){renderer.minimapPanTo(e.clientX,e.clientY);return}if(canvas.matches(':hover'))renderer.hover=eventPoint(e);const heldButton=panButton===1?4:panButton===2?2:0;if(panLast&&heldButton&&(e.buttons&heldButton)){const dx=e.clientX-panLast.x,dy=e.clientY-panLast.y;if(Math.hypot(dx,dy)>0){if(panOrigin&&Math.hypot(e.clientX-panOrigin.x,e.clientY-panOrigin.y)>5)panMoved=true;renderer.pan(-dx,-dy);panLast={x:e.clientX,y:e.clientY}}}if(dragging)renderer.drag={a:dragging,b:eventPoint(e)}})
window.addEventListener('mouseup',e=>{if(minimapPanning&&e.button===0){minimapPanning=false;return}if(panButton===e.button){const endedPanButton=panButton;canvas.classList.remove('is-panning');panLast=null;panButton=null;if(panMoved&&endedPanButton===2){window.clearTimeout(panResetTimer);panResetTimer=window.setTimeout(()=>{panMoved=false;panOrigin=null},800)}else{panMoved=false;panOrigin=null}return}if(!game||!dragging||e.button!==0)return;if(renderer.nuclearObserverContains(e.clientX,e.clientY)||paused||game.winner!==null||game.draw){cancelDragSelection();return}const p=eventPoint(e),screenMoved=dragScreenStart?Math.hypot(e.clientX-dragScreenStart.x,e.clientY-dragScreenStart.y):0;if(screenMoved>6)game.selectRect(dragging,p,e.shiftKey,playerTeam);else{const hit=e.shiftKey?game.selectableUnitAt(p.x,p.y,playerTeam):undefined;if(hit&&game.selected.has(hit.id))game.selected.delete(hit.id);else game.select(p.x,p.y,e.shiftKey,playerTeam)}cancelDragSelection();updateHud()})
window.addEventListener('blur',()=>{panLast=null;panOrigin=null;panMoved=false;panButton=null;minimapPanning=false;cancelDragSelection();pointerOnWorld=false;keys.clear();canvas.classList.remove('is-panning')})
canvas.addEventListener('dblclick',e=>{if(renderer.nuclearObserverContains(e.clientX,e.clientY)||renderer.minimapContains(e.clientX,e.clientY))return;if(!game||paused||replayMode||buildMode)return;const p=eventPoint(e),count=game.selectSameTypeVisible(p.x,p.y,playerTeam,renderer.worldViewportBounds());if(count)toast(`已全選畫面內可見的同兵種：${count} 個`);updateHud()})
window.addEventListener('contextmenu',e=>{
  if(panMoved){e.preventDefault();window.clearTimeout(panResetTimer);panMoved=false;panOrigin=null;return}
  if(!canvas.contains(e.target as Node))return;e.preventDefault();if(renderer.nuclearObserverContains(e.clientX,e.clientY))return;if(dragging){cancelDragSelection();return}if(!panMoved)panOrigin=null
  if(replayMode)return
  if(buildMode){buildMode=null;wallLineStart=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;toast('已取消建造');syncCommandModeUi();return}
  if(!game||paused)return
  const onMinimap=renderer.minimapContains(e.clientX,e.clientY),p=onMinimap?minimapWorldPoint(e.clientX,e.clientY):eventPoint(e);if(onMinimap&&demolishCommandPending){toast('拆除請在主戰場點選建築；小地圖不能指定拆除目標');return}if(!game.selected.size){if(onMinimap){renderer.minimapPanTo(e.clientX,e.clientY);return}toast('請先選取己方部隊或生產建築');return}
  const selected=game.units.filter(unit=>game!.selected.has(unit.id)),buildings=game.buildings.filter(building=>game!.selected.has(building.id))
  if(buildings.length&&!selected.length){const ids=buildings.map(building=>building.id);feedbackAtDestination(p.x,p.y,'rally');const ok=online&&(network.role==='guest'||network.authoritative)?(act({kind:'command',x:p.x,y:p.y,ids,mode:'rally'}),true):game.command(p.x,p.y,playerTeam,ids,'rally');toast(ok?onMinimap?'已從小地圖設定生產集合點':'已設定生產集合點':'無法設定集合點：請選取可生產的建築。');updateHud();return}
  const shelter=onMinimap?undefined:game.buildings.find(building=>building.team===playerTeam&&building.type==='shelter'&&building.progress>=1&&Math.hypot(building.x-p.x,building.y-p.y)<BUILDING.shelter.radius+24),shelterWorkers=selected.filter(unit=>unit.type==='worker'&&unit.buildingId===undefined);if(shelter&&shelterWorkers.length){const action={kind:'shelter',buildingId:shelter.id,ids:shelterWorkers.map(unit=>unit.id),enter:true};if(online&&(network.role==='guest'||network.authoritative))act(action);else if(game.shelterWorkers(shelter.id,action.ids,playerTeam))toast(`已命令 ${shelterWorkers.length} 名拓荒者進入防空洞`);else toast('進入失敗：請確認人數、容量與人員狀態');updateHud();return}
  const mode=demolishCommandPending?'demolish':patrolCommandPending?'patrol':guardCommandPending?'guard':e.shiftKey||tutorialAttackMovePending?'attack-move':'move';patrolCommandPending=false;guardCommandPending=false;demolishCommandPending=false;tutorialAttackMovePending=false
  if(mode==='demolish'&&game.isCeasefireActive()){toast('停戰期間不能拆除建築。');updateHud();return}
  if(selected.length&&selected.every(unit=>unit.buildingId!==undefined)){toast('拓荒者正在施工，完工後才能下達其他命令');return}
  const wasDemolishing=selected.some(unit=>unit.demolishTarget)
  const continuation=!onMinimap&&mode==='move'&&!game.units.some(unit=>unit.team===playerTeam&&unit.type==='transport'&&unit.embarkedOn===null&&Math.hypot(unit.x-p.x,unit.y-p.y)<38)&&selected.some(unit=>unit.type==='worker'&&unit.team===playerTeam&&unit.buildingId===undefined)?game.unfinishedBuildingAt(p.x,p.y,playerTeam):undefined
  const blockedFuel=!onMinimap&&game.nodes.some(node=>node.type==='fuel'&&Math.hypot(node.x-p.x,node.y-p.y)<58)&&game.era[playerTeam]<2
  feedbackAtDestination(p.x,p.y,mode)
  const ok=online&&(network.role==='guest'||network.authoritative)?(act({kind:'command',x:p.x,y:p.y,ids:[...game.selected],mode}),true):game.command(p.x,p.y,playerTeam,undefined,mode)
  if(ok)movementFeedbackForSelected()
  toast(ok?onMinimap?`已從小地圖下達${actionLabel({kind:'command',mode})}`:wasDemolishing&&mode!=='demolish'?`已取消拆除；${actionLabel({kind:'command',mode})}已下達`:continuation?`已指派拓荒者前往續建${BUILDING_NAMES[continuation.type]}，保留原施工進度；多人可加快施工`:`${actionLabel({kind:'command',mode})}已下達`:blockedFuel?'能源採集需先進入現代時代，目前不能採油。':'操作未完成：請選取可行動單位或點擊可採集資源。');updateHud()
})
canvas.addEventListener('wheel',e=>{e.preventDefault();if(renderer.nuclearObserverContains(e.clientX,e.clientY))return;const unit=e.deltaMode===1?33:e.deltaMode===2?innerHeight:1,delta=Math.max(-240,Math.min(240,e.deltaY*unit));renderer.zoomAt(Math.exp(-delta*(e.ctrlKey?.01:.001)),e.clientX,e.clientY)},{passive:false})
let rendererResizeFrame=0;function scheduleRendererResize(){if(rendererResizeFrame)return;rendererResizeFrame=requestAnimationFrame(()=>{rendererResizeFrame=0;renderer.resize()})}window.addEventListener('resize',scheduleRendererResize);window.visualViewport?.addEventListener('resize',scheduleRendererResize);window.addEventListener('orientationchange',scheduleRendererResize)
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.repeat&&!document.getElementById('chat-panel')!.classList.contains('hidden')){const chatToggle=document.getElementById('chat-toggle')!;chatToggle.click();chatToggle.focus();return}if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLElement&&e.target.isContentEditable||battleHolding)return;const key=e.key.toLowerCase();keys.add(key);if(key==='escape'&&!e.repeat){if(dragging){cancelDragSelection()}else if(buildMode){buildMode=null;wallLineStart=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;toast('已取消建造')}else if(nuclearStrikePending){nuclearStrikePending=false;toast('已取消核打擊模式')}else if(patrolCommandPending||guardCommandPending||demolishCommandPending){patrolCommandPending=false;guardCommandPending=false;demolishCommandPending=false;toast('已取消目前命令模式')}else if(document.getElementById('battle-info-toggle')!.getAttribute('aria-expanded')==='true'){document.getElementById('battle-info-toggle')!.click()}else if(!document.getElementById('pause')!.classList.contains('hidden')){paused=false;document.getElementById('pause')!.classList.add('hidden')}else if(game){paused=true;document.getElementById('pause')!.classList.remove('hidden')}}if(key===' '&&game&&!e.repeat){if(e.target instanceof HTMLButtonElement||e.target instanceof HTMLAnchorElement)return;e.preventDefault();if(replayMode&&!paused)toggleReplayPlayback(true);else if(!replayMode)jumpToAlert(e.shiftKey)}if(replayMode&&game&&!paused&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey){if(key==='k'&&!(e.target instanceof HTMLButtonElement))toggleReplayPlayback(true);else if(key==='j'||key==='l'){const seconds=e.shiftKey?60:10;void seekReplayTo(game.tick+(key==='j'?-seconds:seconds)*20);toast(`重播${key==='j'?'倒退':'快轉'} ${seconds} 秒`)}else if(key==='[')cycleReplaySpeed(-1);else if(key===']')cycleReplaySpeed(1)}if(key==='a'&&game&&!paused&&!replayMode&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey){game.selectAll(playerTeam);toast(game.selected.size?`已選取 ${game.selected.size} 個作戰單位`:'目前沒有可全選的軍隊')};if((key==='p'||key==='g')&&game&&!paused&&!replayMode&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey){const combat=game.units.some(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.type!=='worker'&&unit.type!=='transport');if(!combat)toast('請先選取作戰部隊，再使用巡邏／守衛');else{patrolCommandPending=key==='p';guardCommandPending=key==='g';demolishCommandPending=false;toast(key==='p'?'巡邏模式：右鍵點選巡邏路線的另一端':'守衛模式：右鍵指定防守位置');syncCommandModeUi()}}if(['1','2','3','4'].includes(key)&&game&&!paused&&!replayMode&&!e.repeat&&!e.altKey){const selectedUnitIds=[...game.selected].filter(id=>game!.units.some(unit=>unit.id===id));if(e.ctrlKey||e.metaKey){e.preventDefault();if(selectedUnitIds.length){groups[key]=selectedUnitIds;toast(`編隊 ${key} 已設定（${selectedUnitIds.length} 個單位）`)}else toast('請先選取部隊再設定編隊；原有編隊保留。')}else if(e.shiftKey){if(!selectedUnitIds.length)toast('請先選取部隊再加入編隊');else{const alive=(groups[key]??[]).filter(id=>game!.units.some(u=>u.id===id));groups[key]=[...new Set([...alive,...selectedUnitIds])];toast(`已加入編隊 ${key}（共 ${groups[key].length} 個單位）`)}}else{const hadGroup=Boolean(groups[key]?.length),alive=(groups[key]??[]).filter(id=>game!.units.some(u=>u.id===id));if(hadGroup&&!alive.length)delete groups[key];else if(alive.length)groups[key]=alive;game.selected=new Set(alive);toast(game.selected.size?`已選取編隊 ${key}（${game.selected.size} 個單位）`:hadGroup?`編隊 ${key} 的單位已全數陣亡，編隊已清除`:`編隊 ${key} 尚未設定（Ctrl／⌘+${key} 設定）`)}}updateHud()})
window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()))
function cameraMove(dt:number){if(paused)return;const {x,y}=cameraMovementIntent({keys,preset:cameraKeyPreset,pointerOnWorld,pointer:edgePointer,width:renderer.width,height:renderer.height,edgeMargin:24}),length=Math.hypot(x,y);if(length>0)renderer.pan(x/Math.max(1,length)*cameraMoveSpeed*dt,y/Math.max(1,length)*cameraMoveSpeed*dt)}
// 第 79 輪：核彈警報橫幅原本只顯示最近一架 B-2，看不出共有幾架、
// 爆心致命半徑內有我方多少單位與建築、主城是否在範圍內，也沒寫
// 防空洞在致命半徑內擋不住核爆（避難者位置就在防空洞，照樣受害）。
// 改為即時寫明威脅總數、範圍內我方損失風險與疏散／攔截指引。
function refreshNuclearWarningBanner(){
  const banner=document.getElementById("nuclear-warning-banner")!,title=banner.querySelector("strong")!,copy=document.getElementById("nuclear-warning-copy")!,focus=document.getElementById("nuclear-warning-focus")!
  const threats=(game?.units.filter(unit=>unit.hp>0&&unit.type==="b2"&&unit.nuclearTargetTeam!==undefined&&game!.isAlly(playerTeam,unit.nuclearTargetTeam)&&(unit.nuclearStrikeOrder===true||unit.nuclearCountdown!==undefined&&unit.nuclearCountdown>0))??[]).sort((a,b)=>(a.nuclearCountdown??Infinity)-(b.nuclearCountdown??Infinity)||a.id-b.id)
  const threat=threats[0]
  if(threat&&game){
    const hasCountdown=threat.nuclearCountdown!==undefined,aim=threat.nuclearAim??threat
    const counting=threats.filter(unit=>unit.nuclearCountdown!==undefined).length
    const countText=threats.length>1?`共 ${threats.length} 架 B-2 核威脅（${counting} 架已進入投彈倒數），先顯示最急迫一架 · `:''
    const inRadius=(x:number,y:number)=>Math.hypot(x-aim.x,y-aim.y)<=NUCLEAR_LETHAL_RADIUS
    const ownUnits=game.units.filter(unit=>unit.hp>0&&game!.isAlly(playerTeam,unit.team)&&unit.embarkedOn===null&&inRadius(unit.x,unit.y))
    const ownWorkers=ownUnits.filter(unit=>unit.team===playerTeam&&unit.type==='worker').length
    const ownBuildings=game.buildings.filter(building=>building.hp>0&&game!.isAlly(playerTeam,building.team)&&inRadius(building.x,building.y))
    const hqAtRisk=ownBuildings.some(building=>building.type==='hq'&&building.team===playerTeam)
    const riskText=hasCountdown?(ownUnits.length||ownBuildings.length?`致命半徑 ${NUCLEAR_LETHAL_RADIUS} 內有我方單位 ${ownUnits.length} 個（拓荒者 ${ownWorkers} 名）、建築 ${ownBuildings.length} 座${hqAtRisk?'，含我方主城，主城被摧毀將戰敗':''}，立即把單位移出半徑外，防空洞在半徑內也擋不住核爆`:`致命半徑 ${NUCLEAR_LETHAL_RADIUS} 內目前沒有我方單位或建築，仍不要進入爆心周圍`):'投彈倒數尚未開始，先派截擊機或防空砲車攔截，並把爆心附近單位分散移開'
    const aa=game.units.filter(unit=>unit.hp>0&&unit.team===playerTeam&&(unit.type==='aa-vehicle'||unit.type==='interceptor')&&unit.embarkedOn===null&&unit.shelteredIn===undefined).length
    const aaText=aa?`我方防空單位 ${aa} 個（Alt+A 巡覽防空砲車、Alt+X 巡覽空軍）`:'我方目前沒有防空砲車或截擊機可攔截'
    const text=hasCountdown?`${countText}${Math.ceil(threat.nuclearCountdown!)} 秒後爆炸 · 爆心 ${Math.round(aim.x)}, ${Math.round(aim.y)} · ${riskText} · 永久焦土半徑 ${NUCLEAR_FALLOUT_RADIUS} · 短期衝擊半徑 ${NUCLEAR_SHOCK_RADIUS}／${NUCLEAR_SHOCK_DURATION} 秒效率減半 · ${aaText}（世界單位）`:`${countText}已偵測 B-2 核打擊航線 · 爆心預定 ${Math.round(aim.x)}, ${Math.round(aim.y)} · ${riskText} · ${aaText}`
    title.textContent=hasCountdown?"核彈來襲":"核攻擊航線"
    focus.textContent=threats.length>1?`定位（共 ${threats.length} 架）`:'定位'
    focus.setAttribute("aria-label",hasCountdown?`移動畫面到最急迫的核彈落點${threats.length>1?`，共 ${threats.length} 架 B-2 核威脅`:''}`:`移動畫面到 B-2 攔截位置${threats.length>1?`，共 ${threats.length} 架 B-2 核威脅`:''}`)
    focus.title=focus.getAttribute("aria-label")!
    if(copy.textContent!==text)copy.textContent=text
    banner.title='核彈警報：'+text+'。按空白鍵跳到警報位置。'
    banner.setAttribute('aria-label',banner.title)
    focus.classList.remove("hidden");banner.classList.remove("hidden");return
  }
  title.textContent="核彈來襲";focus.textContent='定位';focus.setAttribute("aria-label","移動畫面到核彈落點");focus.title='移動畫面到核彈落點'
  if(performance.now()<globalNuclearAlertUntil){
    const seconds=Math.max(1,Math.ceil((globalNuclearAlertUntil-performance.now())/1000))
    const text=`全圖核警報：B-2 核打擊倒數 ${seconds} 秒，落點情報未公開。先把部隊分散、拓荒者遠離建築密集處，防空單位待命（Alt+A 巡覽防空砲車、Alt+X 巡覽空軍）；落點公布後橫幅會寫明致命半徑內我方單位與建築。`
    if(copy.textContent!==text)copy.textContent=text
    banner.title='核彈警報：'+text
    banner.setAttribute('aria-label',banner.title)
    focus.classList.add("hidden");banner.classList.remove("hidden");return
  }
  banner.classList.add("hidden");focus.classList.remove("hidden")
}
function revealBattleResultIfReady(){
  if(!game||(game.winner===null&&!game.draw))return
  if(tutorialActive)return
  const now=performance.now()/1000,nuclearEffects=game.effects.filter(effect=>effect.type==='blast'&&effect.size>=450)
  if(nuclearEffects.length&&!nuclearFinaleFocused){renderer.focusNuclearBlast(nuclearEffects[0].x,nuclearEffects[0].y,nuclearEffects[0].size);nuclearFinaleFocused=true}
  if(nuclearEffects.some(effect=>renderer.nuclearBlastStatus(effect.x,effect.y,now)!=='complete')||performance.now()<nuclearResultReadyAt)return
  const result=document.getElementById('result')!
  if(!result.classList.contains('hidden'))return
  const didWin=game.didWin(playerTeam)
  // 第 70 輪：戰後結算資訊正確化（只改顯示文字，不新增按鈕）
  const teamLabel=(team:number)=>`${game!.playerNames[team]??`玩家 ${team+1}`}（${FACTIONS[game!.factions[team]].name}${team===playerTeam?' · 你':''}${game!.isAiTeam(team as Team)?' · AI':''}）`
  const winnerTeams=game.winner===null?[]:game.factions.map((_,team)=>team).filter(team=>game!.isAlly(team as Team,game!.winner!))
  const ownHqAlive=game.buildings.some(building=>building.type==='hq'&&building.hp>0&&building.team===playerTeam)
  const modeLabel=replayMode?'重播結算':online?`多人戰局 · ${teamMode==='ffa'?'自由混戰':`${teamMode} 聯盟`}`:`單人戰局 · ${game.factions.length>2?'四方混戰':'1v1'} · AI ${game.aiDifficulty==='hard'?'困難':game.aiDifficulty==='standard'?'標準':'容易'}`
  document.getElementById('result-kicker')!.textContent=`${modeLabel} · 地圖 ${MAPS[game.mapId].name} · ${game.factions.length} 方${game.nuclearEraEnabled?' · 核能時代規則開啟':' · 核能時代規則關閉'}`
  document.getElementById('result-title')!.textContent=game.draw?'戰役平手':didWin?'征服勝利':'戰役失利'
  document.getElementById('result-copy')!.textContent=game.draw?'所有聯盟的主城同時倒下，沒有任何一方獲勝，本場戰役平手。':didWin?`勝方聯盟：${winnerTeams.map(teamLabel).join('、')}。敵方聯盟主城已全倒${ownHqAlive?'':'；你的主城雖已倒下，盟友守住勝利'}。`:`勝方聯盟：${winnerTeams.map(teamLabel).join('、')}。我方聯盟主城已全倒（含投降使主城倒下的情況），調整資源與軍隊編組再挑戰。`
  const allyUnits=game.units.filter(unit=>game!.isAlly(unit.team,playerTeam)).length,enemyUnits=game.units.filter(unit=>!game!.isAlly(unit.team,playerTeam)).length
  const allyBuildings=game.buildings.filter(building=>building.hp>0&&game!.isAlly(building.team,playerTeam)).length,enemyBuildings=game.buildings.filter(building=>building.hp>0&&!game!.isAlly(building.team,playerTeam)).length
  const allyHq=game.buildings.filter(building=>building.type==='hq'&&building.hp>0&&game!.isAlly(building.team,playerTeam)).length,enemyHq=game.buildings.filter(building=>building.type==='hq'&&building.hp>0&&!game!.isAlly(building.team,playerTeam)).length
  const wallet=game.wallets[playerTeam]
  const stats=[`對局時間 ${`${Math.floor(game.time/60)} 分 ${String(Math.floor(game.time%60)).padStart(2,'0')} 秒`}`,`地圖 ${MAPS[game.mapId].name} · ${game.factions.length} 方 · ${modeLabel}`,`我方到達時代 ${ERAS[game.era[playerTeam]]} · 已研發科技 ${game.technologies[playerTeam]?.length??0} 項`,`我方人口 ${game.population(playerTeam)}／上限 ${game.populationCap(playerTeam)}`,`我方剩餘資源 ${(Object.keys(RESOURCE_NAMES) as Resource[]).map(resource=>RESOURCE_NAMES[resource]+' '+Math.floor(wallet[resource])).join(' · ')}`,`我方存活單位 ${allyUnits} · 建築 ${allyBuildings}（主城 ${allyHq}）`,`敵方存活單位 ${enemyUnits} · 建築 ${enemyBuildings}（主城 ${enemyHq}）`]
  if(game.nuclearEraEnabled)stats.push(`我方核彈庫存 ${game.nuclearWarheads[playerTeam]??0} 枚`)
  let statsEl=document.getElementById('result-stats')
  if(!statsEl){statsEl=document.createElement('p');statsEl.id='result-stats';statsEl.setAttribute('aria-label','本局結算數據');result.querySelector('.result-actions')?.before(statsEl)}
  statsEl.textContent=stats.join('\n')
  const againButton=document.getElementById('again') as HTMLButtonElement,returnButton=document.getElementById('return-main-menu') as HTMLButtonElement
  againButton.title=online?'向原房間戰友提議再戰一局，須全員同意才開新局；有人離線時不會改由 AI 代打':'用目前主畫面設定（地圖、勢力、AI 難度）直接再開一局單人戰局'
  againButton.setAttribute('aria-label',againButton.title)
  returnButton.title=online?'離開本局並返回主畫面；房間與再戰提議隨之結束':'結束本局並返回主畫面，可重新選擇地圖、勢力與難度'
  returnButton.setAttribute('aria-label',returnButton.title)
  result.classList.remove('hidden')
}
function loopBody(time:number){const dt=lastTime?Math.min(.2,(time-lastTime)/1000):0;lastTime=time;renderer.stepCamera(dt);cameraMove(dt);const mayAdvance=replayMode?replayPlaying:!online||network.role==='host'&&!network.authoritative;if(game&&!paused&&!frameRecoveryPaused&&!battleHolding&&game.winner===null&&!game.draw&&mayAdvance){accumulator+=dt*(replayMode?replaySpeed:1);let count=0;while(accumulator>=.05&&count<20){game.update(.05);accumulator-=.05;count++}const events=game.drainEvents();for(const e of events){recordAlertEvent(e);if(canReceiveBattleAudio(e,playerTeam)){if(e.type==='hit'||e.type==='blast')reportCombatEvent(e);audio.play(e)}if(e.type==='nuclear-global-alert'){showGlobalNuclearAlert(e.countdownSeconds??NUCLEAR_COUNTDOWN_SECONDS);reportGlobalNuclearAlert(e.countdownSeconds??NUCLEAR_COUNTDOWN_SECONDS);if(online&&network.role==='host'&&!network.authoritative){p2pGlobalAlertWasActive=(e.countdownSeconds??NUCLEAR_COUNTDOWN_SECONDS)>0;lastP2PGlobalAlertAt=time}}if(online&&network.role==='host'&&!network.authoritative)relayBattleAudio(e);if(e.type==='air-raid'&&e.team===playerTeam){setAirRaidAlert(true);toast(e.message??'空襲警報：敵機接近！請疏散人員。')}if(e.type==='air-raid-clear'&&e.team===playerTeam){setAirRaidAlert(false);toast('空襲警報解除：防空洞裡的拓荒者可按「撤出避難人員」回去工作（V 巡覽防空洞）')}if((e.type==='nuclear-warning'||e.type==='nuclear-detected')&&e.team!==undefined&&game.isAlly(playerTeam,e.team))toast(e.message??(e.type==='nuclear-detected'?'偵測到 B-2 核打擊航線':'核彈來襲：攔截 B-2！'));if(e.type==='nuclear-explosion'){nuclearResultReadyAt=Math.max(nuclearResultReadyAt,performance.now()+NUCLEAR_BLAST_DURATION_SECONDS*1000);if(canReceiveBattleAudio(e,playerTeam))toast(e.message??'核爆發生')}if(e.type==='train'&&e.team===playerTeam&&e.producerId!==undefined&&game.selected.has(e.producerId))toast((e.unitType&&e.unitType!=='tower'?UNIT_NAMES[e.unitType]:'部隊')+'已從所選建築出兵');if(e.type==='advance'&&e.team===playerTeam)toast(`進入${ERAS[game.era[playerTeam]]}`);if(e.type==='research'&&e.team===playerTeam&&e.tech)toast(`研發完成：${TECHNOLOGIES[e.tech].name}`);if(e.type==='warning'&&(e.team===undefined||e.team===playerTeam))toast(e.message??'操作未成功：請查看資源與條件');if(e.type==='recycle'&&e.team===playerTeam)toast(e.message??'戰場回收：部分材料已回收');if(e.type==='win'){if(online&&network.role==='host'){if(!network.authoritative){const consent=matchRecordConsent,hostTeam=consent?.hostTeam??0;const seats:PublicRecordSeat[]=game.playerNames.map((name,index)=>{const team=index as Team;return{name,isHuman:team===hostTeam||(consent?.guests.has(team)??false),consented:team===hostTeam?(consent?.host??false):(consent?.guests.get(team)??false)}});const assessment=assessPublicRecord(seats);if(assessment.recordable)network.recordPublicMatch({map:game.mapId,players:game.playerNames.map((name,index)=>{const team=index as Team;return team===hostTeam||(consent?.guests.has(team)??false)?name:`AI（席位 ${team+1}）`}),winnerTeam:game.draw?null:game.winner,draw:game.draw,durationSeconds:game.time,alliances:game.alliances},roundId);else{status(assessment.reason);toast(assessment.reason)}}for(const [peerId] of hostHumans)sendPeerCheckpoint(peerId,'snapshot',true)}}}audio.update(dt,events.some(e=>e.type==='hit'||e.type==='blast'||e.type==='nuclear-explosion'))}
  revealBattleResultIfReady()
  if(replayMode&&game?.replayComplete){replayPlaying=false;if(!replayFinishNotified){replayFinishNotified=true;toast(game.replayVerified?'重播結束：狀態驗證通過':'重播結束：狀態驗證失敗')}}
  relayP2PGlobalNuclearState(time);if(game&&time-lastHud>220){updateHud(false);updateCeasefireBanner();updateCeasefireControls();lastHud=time}refreshNuclearWarningBanner();refreshAirRaidBanner();try{renderer.render(game,time/1000,playerTeam);consecutiveFrameFailures=0}catch(error){consecutiveFrameFailures++;console.error('戰場繪製失敗，已重設畫布狀態並繼續遊戲。',error);if(consecutiveFrameFailures>=3){frameRecoveryPaused=true;status('戰場繪製連續失敗，模擬已安全暫停；畫面與控制面板仍可使用。請重新整理後重開戰局。')}else status(`畫面正在自動復原（${consecutiveFrameFailures}/3）；若仍無法操作，請重新整理頁面。`);const context=canvas.getContext('2d');if(context){context.setTransform(1,0,0,1,0,0);context.globalAlpha=1;context.globalCompositeOperation='source-over';context.filter='none';context.clearRect(0,0,canvas.width,canvas.height)}}}
function loop(time:number){try{loopBody(time)}catch(error){consecutiveFrameFailures++;console.error('遊戲影格更新失敗，已保留畫面迴圈並嘗試復原。',error);if(consecutiveFrameFailures>=3){frameRecoveryPaused=true;status('遊戲連續發生錯誤，已安全暫停模擬；畫面與控制面板仍可使用。請重新整理後重開戰局。')}else status(`遊戲畫面正在復原（${consecutiveFrameFailures}/3）；若仍無法操作，請重新整理頁面。`);const context=canvas.getContext('2d');if(context){context.setTransform(1,0,0,1,0,0);context.globalAlpha=1;context.globalCompositeOperation='source-over';context.filter='none'}}finally{try{hideToast(time)}catch{}requestAnimationFrame(loop)}}
requestAnimationFrame(loop)
setInterval(()=>{if(!game||!online||network.authoritative||network.role!=='host'||!started||battleHolding)return;for(const [peerId] of hostHumans){if(matchmakingAiGame&&peerId===pendingChallengePeer)continue;sendPeerCheckpoint(peerId,'snapshot',peerResyncPending.has(peerId))}},150)
setInterval(()=>{if(!game||!online||network.authoritative||network.role!=='host'||!started||battleHolding)return;const now=Date.now();if(now-lastHandoffCheckpointAt>=900)sendHandoffCheckpoint(now)},300)

// 第 12 輪：聊天輸入回憶與長度提示（不新增按鈕）
for(const chatInputId of ['chat-input','prejoin-chat-input']){
  const input=document.getElementById(chatInputId) as HTMLInputElement|null
  if(!input)continue
  let lastSent='',draftBeforeRecall='',limitToastShown=false
  input.form?.addEventListener('submit',()=>{const sent=input.value.trim();if(sent)setTimeout(()=>{if(!input.value){lastSent=sent;draftBeforeRecall=''}},0)})
  input.addEventListener('keydown',event=>{
    if(event.key==='ArrowUp'&&lastSent&&!event.isComposing){event.preventDefault();if(input.value!==lastSent)draftBeforeRecall=input.value;input.value=lastSent;input.setSelectionRange(input.value.length,input.value.length)}
    else if(event.key==='ArrowDown'&&input.value===lastSent&&draftBeforeRecall!==input.value){event.preventDefault();input.value=draftBeforeRecall;input.setSelectionRange(input.value.length,input.value.length)}
  })
  input.addEventListener('input',()=>{
    if(input.value.length>=240&&!limitToastShown){limitToastShown=true;toast('訊息最多 240 字，超過的部分打不進去')}
    if(input.value.length<240)limitToastShown=false
  })
}
for(const nicknameId of ['player-nickname','invite-nickname']){
  const input=document.getElementById(nicknameId) as HTMLInputElement|null
  if(!input)continue
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();input.blur()}})
  input.addEventListener('blur',()=>{input.value=input.value.trim();input.dispatchEvent(new Event('input',{bubbles:true}))})
}

// 第 13 輪：設定滑桿讀值與還原預設（不新增按鈕）
for(const [sliderId,defaultValue,formatValue] of [
  ['music-volume','8',(value:string)=>`${value}%`],
  ['intro-music-volume','8',(value:string)=>`${value}%`],
  ['sfx-volume','100',(value:string)=>`${value}%`],
  ['intro-sfx-volume','100',(value:string)=>`${value}%`],
  ['camera-speed','590',(value:string)=>`${value} 單位／秒`],
  ['hud-scale','100',(value:string)=>`${value}%`],
] as const){
  const slider=document.getElementById(sliderId) as HTMLInputElement|null
  if(!slider)continue
  const showValue=()=>slider.setAttribute('aria-valuetext',formatValue(slider.value))
  showValue()
  slider.addEventListener('input',showValue)
  if(!slider.title.includes('點兩下'))slider.title=`${slider.title?`${slider.title}；`:''}點兩下還原預設值 ${formatValue(defaultValue)}`
  slider.addEventListener('dblclick',()=>{
    if(slider.value===defaultValue)return
    slider.value=defaultValue
    slider.dispatchEvent(new Event('input',{bubbles:true}))
    toast(`已還原預設值 ${formatValue(defaultValue)}`)
  })
}

// 第 14 輪：檔案拖放載入與下載檔名（不新增按鈕）
// 下載改用本地時間檔名，連結先掛上畫面再點（部分瀏覽器需要），
// 釋放網址延後，避免下載還沒開始就被取消。
function downloadJsonFile(serialized:string,prefix:string){
  const now=new Date(),pad=(value:number)=>String(value).padStart(2,'0')
  const stamp=`${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  const url=URL.createObjectURL(new Blob([serialized],{type:'application/json'})),link=document.createElement('a')
  link.href=url;link.download=`${prefix}-${stamp}.json`;document.body.append(link);link.click();link.remove()
  window.setTimeout(()=>URL.revokeObjectURL(url),4000)
}
// 把存檔/重播檔拖進視窗原本會讓瀏覽器直接離開遊戲開啟檔案，
// 進行中的戰局就沒了；改為攔截拖放並直接載入（存檔或重播自動辨識）。
let lastDragHintAt=0
window.addEventListener('dragenter',event=>{
  if(!event.dataTransfer?.types.includes('Files'))return
  event.preventDefault()
  const now=Date.now()
  if(now-lastDragHintAt>3000){lastDragHintAt=now;toast('放開即可載入存檔或重播檔')}
})
window.addEventListener('dragover',event=>{
  if(!event.dataTransfer?.types.includes('Files'))return
  event.preventDefault();event.dataTransfer.dropEffect='copy'
})
window.addEventListener('drop',event=>{
  if(!event.dataTransfer?.types.includes('Files'))return
  event.preventDefault()
  const files=Array.from(event.dataTransfer.files)
  if(!files.length)return
  if(files.length>1)toast('一次只能載入一個檔案，已使用第一個')
  void loadDroppedGameFile(files[0])
})
async function loadDroppedGameFile(file:File){
  if(online){toast('多人戰局不能拖放載入存檔或重播；請先結束多人戰局');return}
  if(file.size>32*1024*1024){toast('檔案超過 32 MiB 上限，無法載入');return}
  let parsed:unknown
  try{parsed=JSON.parse(await file.text())}catch{toast('這個檔案不是存檔或重播檔，無法載入');return}
  const candidate=new RTSGame('jianguo')
  if(candidate.restoreCheckpoint(parsed)){
    if(game&&started&&game.winner===null&&!game.draw&&!window.confirm(`拖放的存檔「${file.name}」內容：\n${describeGameSave(candidate)}\n\n載入會取代目前進行中的戰局，未儲存的進度會遺失。\n目前戰局：${describeGameSave(game)}\n確定要載入嗎？`))return
    clearControlGroups();game=candidate;playerTeam=0;started=true;frameRecoveryPaused=false;consecutiveFrameFailures=0;scheduleMapHelpCollapse();paused=false;replayMode=false;lastTime=0;accumulator=0;document.getElementById('pause')!.classList.add('hidden');document.getElementById('intro')!.classList.add('hidden');document.getElementById('top-hud')!.classList.remove('hidden');document.getElementById('bottom-hud')!.classList.remove('hidden')
    const home=game.buildings.find(building=>building.type==='hq'&&building.team===playerTeam);renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);updateHud();refreshCheckpointButtonTitles();toast(`已還原存檔（${describeGameSave(game)}）`);return
  }
  const replay=loadReplay(parsed)
  if(replay){
    if(game&&started&&!replayMode&&game.winner===null&&!game.draw&&!window.confirm(`播放拖放的重播「${file.name}」：\n${describeReplaySave(parsed)??'重播內容無法讀取'}\n\n會結束目前進行中的戰局，未儲存的進度會遺失。\n目前戰局：${describeGameSave(game)}\n確定要播放嗎？`))return
    network.close();online=false;clearControlGroups();playerTeam=0;game=replay;started=true;frameRecoveryPaused=false;consecutiveFrameFailures=0;scheduleMapHelpCollapse();paused=false;replayMode=true;replayPlaying=true;replaySpeed=1;replayFinishNotified=false;buildMode=null;wallLineStart=null;renderer.buildGhost=null;renderer.buildLineAnchor=null;lastTime=0;accumulator=0;document.getElementById('result')!.classList.add('hidden');document.getElementById('pause')!.classList.add('hidden');document.getElementById('intro')!.classList.add('hidden');document.getElementById('top-hud')!.classList.remove('hidden');document.getElementById('bottom-hud')!.classList.remove('hidden')
    const home=game.buildings.find(building=>building.type==='hq'&&building.team===0);renderer.center(home?.x??WORLD.width/2,home?.y??WORLD.height/2);updateHud();toast(`重播播放中（${describeReplaySave(parsed)??'內容無法讀取'}）`);return
  }
  toast('這個檔案不是存檔或重播檔，無法載入')
}

// 第 15 輪：鍵盤鏡頭輔助（不新增按鈕）
// 原本縮放只能用滾輪/捏合，沒有滾輪的鍵盤使用者無法縮放；
// 也沒有快速回主城或跳到選取部隊的按鍵，方向鍵移動鏡頭時還會捲動頁面。
window.addEventListener('keydown',event=>{
  if(!game||!started||battleHolding)return
  if(event.ctrlKey||event.metaKey||event.altKey)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||target instanceof HTMLElement&&target.isContentEditable)return
  if(target instanceof HTMLElement&&target.classList.contains('tab'))return
  const centerX=innerWidth/2,centerY=innerHeight/2
  if(event.key==='+'||event.key==='='||event.key==='PageUp'){event.preventDefault();renderer.zoomAt(1.18,centerX,centerY)}
  else if(event.key==='-'||event.key==='_'||event.key==='PageDown'){event.preventDefault();renderer.zoomAt(1/1.18,centerX,centerY)}
  else if(event.key==='0'&&!event.repeat){event.preventDefault();renderer.zoomAt(1/Math.max(.01,renderer.camera.zoom),centerX,centerY);toast('鏡頭縮放已還原')}
  else if(event.key==='Home'&&!event.repeat){
    event.preventDefault()
    const home=game.buildings.find(building=>building.type==='hq'&&building.team===playerTeam&&building.hp>0)
    if(home){renderer.center(home.x,home.y);toast('已回到主城')}else toast('主城已倒下，無法定位')
  }
  else if(event.key==='End'&&!event.repeat){
    event.preventDefault()
    const members=[...game.units,...game.buildings].filter(item=>game!.selected.has(item.id)&&item.hp>0)
    if(members.length){renderer.center(members.reduce((sum,item)=>sum+item.x,0)/members.length,members.reduce((sum,item)=>sum+item.y,0)/members.length);toast('已跳到選取部隊位置')}else toast('目前沒有選取的部隊或建築')
  }
  else if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))event.preventDefault()
})

// 第 16 輪：中文輸入與貼上整理（不新增按鈕）
// 中文輸入法選字時按 Enter 是確認選字，不是送出；聊天與洽談
// 表單原本沒有擋 isComposing，選字 Enter 可能直接把半句送出去。
// 貼上多行文字進單行輸入框時換行會被默默吃掉、超過上限也被
// 默默截斷；改為整理成一行並跳白話提示。手機自動修正也可能
// 改掉遊戲用語，一併關閉這些欄位的自動修正與拼字檢查。
for(const textInputId of ['chat-input','prejoin-chat-input','player-nickname','invite-nickname']){
  const input=document.getElementById(textInputId) as HTMLInputElement|null
  if(!input)continue
  input.setAttribute('autocorrect','off')
  input.spellcheck=false
  const limit=input.maxLength>0?input.maxLength:240
  input.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.isComposing)event.preventDefault()
  })
  input.addEventListener('paste',event=>{
    const pasted=event.clipboardData?.getData('text')??''
    if(!pasted)return
    const start=input.selectionStart??input.value.length,end=input.selectionEnd??input.value.length
    const merged=/[\r\n\t]/.test(pasted)
    const cleaned=pasted.replace(/\s*[\r\n]+\s*/g,' ').replace(/\t+/g,' ')
    const room=Math.max(0,limit-(input.value.length-(end-start)))
    if(!merged&&cleaned.length<=room)return
    event.preventDefault()
    const inserted=cleaned.slice(0,room)
    input.value=input.value.slice(0,start)+inserted+input.value.slice(end)
    const caret=start+inserted.length
    input.setSelectionRange(caret,caret)
    input.dispatchEvent(new Event('input',{bubbles:true}))
    if(cleaned.length>room)toast(`最多 ${limit} 字，超過的部分沒有貼上`)
    else toast('已把多行文字整理成一行')
  })
}

// 第 17 輪：對話框焦點與快捷鍵說明（不新增按鈕）
// 戰場選單與結算畫面原本沒有 dialog 標記，開啟時鍵盤焦點還留在
// 被遮住的戰場按鈕上，按 Tab 會跳到看不見的地方、按 Enter 可能
// 誤觸；應戰/停戰/再戰等 modal 也一樣。改為：開啟時焦點移入卡片、
// Tab 只在對話框內循環、關閉後焦點回到開啟前的位置。
// 聖誕驚喜已有自己的焦點管理、共用對戰需讓 iframe 取得焦點，不納入。
for(const [dialogId,dialogLabel] of [['pause','戰場選單'],['result','戰役結算']] as const){
  const dialog=document.getElementById(dialogId)
  if(dialog&&!dialog.getAttribute('role')){
    dialog.setAttribute('role','dialog')
    dialog.setAttribute('aria-modal','true')
    dialog.setAttribute('aria-label',dialogLabel)
  }
}
const managedDialogs=Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'))
  .filter(dialog=>dialog.id!=='christmas-surprise'&&dialog.id!=='shared-online')
const dialogReturnFocus=new Map<HTMLElement,HTMLElement|null>()
for(const dialog of managedDialogs){
  const card=dialog.firstElementChild as HTMLElement|null
  if(card)card.tabIndex=-1
  let wasVisible=!dialog.classList.contains('hidden')
  new MutationObserver(()=>{
    const visible=!dialog.classList.contains('hidden')
    if(visible===wasVisible)return
    wasVisible=visible
    if(visible){
      const active=document.activeElement as HTMLElement|null
      dialogReturnFocus.set(dialog,active&&!dialog.contains(active)?active:null)
      card?.focus({preventScroll:true})
    }else{
      const back=dialogReturnFocus.get(dialog)
      dialogReturnFocus.delete(dialog)
      if(back&&back.isConnected&&back.getClientRects().length)back.focus({preventScroll:true})
    }
  }).observe(dialog,{attributes:true,attributeFilter:['class']})
}
document.addEventListener('keydown',event=>{
  if(event.key!=='Tab')return
  const dialog=[...managedDialogs].reverse().find(item=>!item.classList.contains('hidden'))
  if(!dialog)return
  const focusables=Array.from(dialog.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]'))
    .filter(item=>item.tabIndex>=0&&!(item as HTMLButtonElement).disabled&&item.getClientRects().length)
  if(!focusables.length)return
  const active=document.activeElement as HTMLElement|null
  const index=active?focusables.indexOf(active):-1
  if(index===-1){event.preventDefault();focusables[event.shiftKey?focusables.length-1:0].focus()}
  else if(event.shiftKey&&index===0){event.preventDefault();focusables[focusables.length-1].focus()}
  else if(!event.shiftKey&&index===focusables.length-1){event.preventDefault();focusables[0].focus()}
},true)
// 戰場選單的操作說明漏了第 15 輪新增的鍵盤鏡頭按鍵，補上讓玩家查得到。
const pauseHelp=document.querySelector('#pause .pause-card>p')
if(pauseHelp&&!pauseHelp.textContent?.includes('Home')){
  pauseHelp.textContent+='鍵盤鏡頭：+／- 放大縮小、0 還原縮放，Home 回到主城，End 跳到選取部隊位置。編隊：Ctrl／⌘+1～4 設定、Shift+1～4 加入；P 巡邏、G 守衛（需先選作戰部隊）。重播時空白鍵或 K 暫停／繼續，J／L 前後跳 10 秒（Shift+J／L 跳 60 秒），[／] 調整重播速度。'
}

// 右鍵點訓練卡取消佇列最後一名該兵種，不必先選建築再找取消卡；指令區右鍵不跳瀏覽器選單。
commandGrid.addEventListener('contextmenu',event=>{
  event.preventDefault()
  if(!game||battleHolding||replayMode)return
  const card=(event.target as HTMLElement).closest<HTMLButtonElement>('.command-button[data-train-unit]')
  const type=card?.dataset.trainUnit as UnitType|undefined
  if(!type)return
  const producerId=card?.dataset.producerId?Number(card.dataset.producerId):undefined
  const producers=game.buildings.filter(building=>building.team===playerTeam&&building.type===UNIT[type].home&&(producerId===undefined||building.id===producerId))
  let target:{producerId:number;index:number}|null=null
  for(const producer of producers){const index=producer.queue.map(item=>item.type).lastIndexOf(type);if(index>=0&&(!target||index>target.index))target={producerId:producer.id,index}}
  if(!target){toast('佇列中沒有'+UNIT_NAMES[type]+'可取消');return}
  if(online&&(network.role==='guest'||network.authoritative)){act({kind:'cancel-training',producerId:target.producerId,queueIndex:target.index});toast('已送出取消'+UNIT_NAMES[type]+'訓練（佇列最後一名）');return}
  if(game.cancelTraining(target.producerId,target.index,playerTeam)){toast(UNIT_NAMES[type]+'訓練已取消（佇列最後一名），未完成材料返還 75%');updateHud()}else toast('訓練取消失敗：佇列狀態已改變')
})
if(pauseHelp&&!pauseHelp.textContent?.includes('Shift+點訓練卡')){
  pauseHelp.textContent+='批量操作：Shift+點訓練卡一次排 5 名、Shift+點市場交易一次 5 次（資源或人口不足時只做得下的數量）；右鍵點訓練卡取消佇列最後一名該兵種。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('Shift 連續建造')){
  pauseHelp.textContent+='連續建造：建造時 Shift+左鍵放置後可繼續點下一個位置，不必重選建築卡；拉牆線時 Shift+點終點會以終點接續下一段。右鍵或 Esc 結束建造模式。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('警報巡覽')){
  pauseHelp.textContent+='警報巡覽：按空白鍵跳到最近警報，再按依序看較早的受攻位置（保留最近 8 處、2 分鐘），Shift+空白鍵往回看。'
}

// 第 26 輪：選取子群組循環（不新增按鈕）
// 框選混到拓荒者與作戰部隊時，指令區只剩說明文字，拓荒者不能
// 直接建造、生產建築也看不到訓練卡，必須重新框選。改為 Tab 依
// 兵種／建築種類循環子群組（數量多者先），Shift+Tab 往回，循環
// 一圈回到完整選取；切到拓荒者子群組時指令區自然顯示建造卡。
// 選取是本機狀態，不影響平衡與同步格式。只在焦點位於戰場畫布
// 或頁面本體、且沒有對話框開啟時攔截 Tab，按鈕與輸入框的鍵盤
// 導覽維持原樣；只有一種兵種時不攔截。
let subgroupBase:number[]|null=null,subgroupCursor=-1
function subgroupGroups(ids:number[]){
  const byKey=new Map<string,{name:string;ids:number[]}>()
  for(const id of ids){
    const unit=game?.units.find(item=>item.id===id&&item.hp>0)
    const building=unit?undefined:game?.buildings.find(item=>item.id===id&&item.hp>0)
    if(!unit&&!building)continue
    const key=unit?`unit:${unit.type}`:`building:${building!.type}`
    const name=unit?UNIT_NAMES[unit.type]:BUILDING_NAMES[building!.type]
    const group=byKey.get(key)??{name,ids:[]}
    group.ids.push(id);byKey.set(key,group)
  }
  return [...byKey.values()].sort((a,b)=>b.ids.length-a.ids.length||a.name.localeCompare(b.name,'zh-Hant'))
}
function sameIdSet(a:number[],b:number[]){
  if(a.length!==b.length)return false
  const set=new Set(b)
  return a.every(id=>set.has(id))
}
window.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||battleHolding||paused)return
  const active=document.activeElement
  if(active&&active!==document.body&&active!==canvas)return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  const aliveIds=(ids:number[])=>ids.filter(id=>game!.units.some(item=>item.id===id&&item.hp>0)||game!.buildings.some(item=>item.id===id&&item.hp>0))
  const current=aliveIds([...game.selected])
  let base=subgroupBase?aliveIds(subgroupBase):null
  if(base){
    const groups=subgroupGroups(base)
    const onBase=sameIdSet(current,base)
    const onGroup=subgroupCursor>=0&&subgroupCursor<groups.length&&sameIdSet(current,groups[subgroupCursor].ids)
    if(!onBase&&!onGroup)base=null
  }
  if(!base){base=current;subgroupCursor=-1}
  const groups=subgroupGroups(base)
  if(groups.length<2){subgroupBase=null;subgroupCursor=-1;return}
  event.preventDefault()
  subgroupBase=base
  subgroupCursor+=event.shiftKey?-1:1
  if(subgroupCursor>groups.length-1)subgroupCursor=-1
  if(subgroupCursor<-1)subgroupCursor=groups.length-1
  if(subgroupCursor===-1){
    game.selected=new Set(base)
    toast(`已回到完整選取（${base.length} 個，Tab 再切換子群組）`)
  }else{
    const group=groups[subgroupCursor]
    game.selected=new Set(group.ids)
    toast(`子群組 ${subgroupCursor+1}／${groups.length}：${group.name}×${group.ids.length}（Tab 下一組，Shift+Tab 上一組）`)
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('子群組')){
  pauseHelp.textContent+='選取子群組：框選多種兵種後按 Tab 依兵種循環子群組（例如只選拓荒者來建造），Shift+Tab 往回，循環一圈回到完整選取。'
}

// 第 27 輪：原地待命快捷鍵（不新增按鈕）
// 部隊追敵追過頭、或想立刻停下守住路口時，原本要把滑鼠移回左下
// 按「防禦」按鈕，戰況緊急時來不及。改為 H 原地待命（停止移動、
// 守住目前位置，只在防區內接敵，沿用既有 behavior-defense 命令，
// 線上同步格式不變）、Shift+H 恢復攻擊模式（主動追擊）。
// S 已是鏡頭下移鍵，故用 H（Hold）。下令時一併清掉巡邏／守衛／
// 拆除待命模式，下一次右鍵不會誤下舊命令；連按兩次 H 鏡頭移到
// 部隊中心（與編隊連按一致）。暫停、重播、輸入框與對話框中不觸發。
let lastHoldPressAt=0
window.addEventListener('keydown',event=>{
  if(event.key.toLowerCase()!=='h'||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  const units=game.units.filter(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.hp>0&&unit.type!=='worker'&&unit.type!=='transport'&&unit.embarkedOn===null&&unit.buildingId===undefined)
  if(!units.length){toast('請先選取作戰部隊，再按 H 原地待命');return}
  const point=units.reduce((sum,unit)=>({x:sum.x+unit.x/units.length,y:sum.y+unit.y/units.length}),{x:0,y:0})
  const wasDemolishing=units.some(unit=>unit.demolishTarget)
  const hadPending=patrolCommandPending||guardCommandPending||demolishCommandPending
  patrolCommandPending=false;guardCommandPending=false;demolishCommandPending=false
  const mode=event.shiftKey?'behavior-attack':'behavior-defense'
  act({kind:'command',x:point.x,y:point.y,ids:units.map(unit=>unit.id),mode})
  syncCommandModeUi()
  const now=performance.now(),doublePress=now-lastHoldPressAt<400
  lastHoldPressAt=now
  if(doublePress&&!event.shiftKey)renderer.center(point.x,point.y)
  toast(event.shiftKey?`已恢復攻擊模式：${units.length} 個單位會主動追擊附近敵軍（按 H 原地待命）`:`原地待命：${units.length} 個單位停止移動、守住目前位置${wasDemolishing?'（已取消拆除）':''}${hadPending?'（已取消待命命令模式）':''}；Shift+H 恢復攻擊模式`)
  updateHud()
})
for(const [behavior,shortcut] of [['attack','Shift+H'],['defense','H'],['patrol','P']] as const){
  const button=document.querySelector<HTMLButtonElement>(`[data-behavior="${behavior}"]`)
  if(button&&!button.title.includes('快捷鍵'))button.title+=`（快捷鍵 ${shortcut}）`
}
if(pauseHelp&&!pauseHelp.textContent?.includes('原地待命')){
  pauseHelp.textContent+='原地待命：選取作戰部隊按 H 立刻停止移動、守住目前位置（連按兩次 H 鏡頭移到部隊中心），Shift+H 恢復攻擊模式主動追擊。'
}

// 第 28 輪：快速定位（鏡頭書籤、回上一位置、生產建築與閒置部隊巡覽，不新增按鈕）
// 大地圖多線作戰時，鏡頭在主城、前線、礦區之間來回拉很花時間，
// 生產建築佇列空了、部隊閒置沒事做也不容易發現。改為：
// Shift+5～8 把目前鏡頭位置與縮放存成書籤，按 5～8 直接跳回，
// Alt+5～8 清除；書籤跳轉與巡覽跳轉前自動記下原位置，按 `（反引號）
// 回到跳轉前的位置，再按一次切回來。E／Shift+E 依序選取並跳到
// 己方生產建築（佇列空的排前面，提醒補產），R／Shift+R 依序選取
// 並跳到閒置作戰部隊（不含原地待命、巡邏、守衛中的部隊）。
// 全部是本機鏡頭與選取狀態，不影響平衡與同步格式；新戰局自動
// 清除書籤。重播時可用書籤與回上一位置，巡覽只在實戰可用。
type CameraView={x:number;y:number;zoom:number}
const cameraBookmarks=new Map<string,CameraView>()
let previousCameraView:CameraView|null=null
let bookmarkGame:unknown=null
let lastProducerCycleId=0,lastIdleCombatCycleId=0
function currentCameraView():CameraView{
  return{x:renderer.camera.x+renderer.width/(2*renderer.camera.zoom),y:renderer.camera.y+renderer.height/(2*renderer.camera.zoom),zoom:renderer.camera.zoom}
}
function applyCameraView(view:CameraView){
  renderer.center(view.x,view.y)
  if(Math.abs(view.zoom-renderer.camera.zoom)>.01)renderer.zoomAt(view.zoom/renderer.camera.zoom,renderer.width/2,renderer.height/2)
}
function jumpCameraTo(view:CameraView){
  const before=currentCameraView()
  if(Math.hypot(before.x-view.x,before.y-view.y)>1)previousCameraView=before
  applyCameraView(view)
}
window.addEventListener('keydown',event=>{
  if(event.repeat||event.ctrlKey||event.metaKey)return
  if(!game||!started||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==bookmarkGame){bookmarkGame=game;cameraBookmarks.clear();previousCameraView=null;lastProducerCycleId=0;lastIdleCombatCycleId=0}
  const digit=/^(?:Digit|Numpad)([5-8])$/.exec(event.code)?.[1]
  if(digit){
    if(event.altKey){
      toast(cameraBookmarks.delete(digit)?`鏡頭書籤 ${digit} 已清除`:`鏡頭書籤 ${digit} 本來就沒有設定（Shift+${digit} 設定）`)
    }else if(event.shiftKey){
      cameraBookmarks.set(digit,currentCameraView())
      toast(`鏡頭書籤 ${digit} 已設定：按 ${digit} 跳回這裡，Alt+${digit} 清除`)
    }else{
      const view=cameraBookmarks.get(digit)
      if(!view){toast(`鏡頭書籤 ${digit} 還沒設定：先把鏡頭移到想記住的位置，再按 Shift+${digit}`);return}
      jumpCameraTo(view)
      toast(`已跳到鏡頭書籤 ${digit}（按 \` 回到跳轉前的位置）`)
    }
    return
  }
  if(event.code==='Backquote'&&!event.altKey&&!event.shiftKey){
    if(!previousCameraView){toast('還沒有跳轉前的位置：先用書籤 5～8、E 或 R 跳到別處，再按 ` 回來');return}
    const back=previousCameraView
    previousCameraView=currentCameraView()
    applyCameraView(back)
    toast('已回到跳轉前的位置（再按 ` 切回去）')
    return
  }
  if(event.altKey||paused||replayMode)return
  const key=event.key.toLowerCase()
  if(key==='e'){
    const homes=new Set(Object.values(UNIT).map(unit=>unit.home))
    const producers=game.buildings
      .filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&homes.has(building.type))
      .sort((a,b)=>(a.queue.length?1:0)-(b.queue.length?1:0)||a.id-b.id)
    if(!producers.length){toast('目前沒有完工的生產建築');return}
    const current=producers.findIndex(building=>building.id===lastProducerCycleId)
    const next=producers[(current+(event.shiftKey?-1:1)+producers.length)%producers.length]
    lastProducerCycleId=next.id
    game.selected=new Set([next.id])
    jumpCameraTo({x:next.x,y:next.y,zoom:renderer.camera.zoom})
    toast(`生產建築 ${producers.indexOf(next)+1}／${producers.length}：${BUILDING_NAMES[next.type]}${next.queue.length?`（佇列 ${next.queue.length} 名生產中）`:'（佇列是空的，可以補產）'}，E 下一座、Shift+E 上一座`)
    updateHud()
  }else if(key==='r'){
    const idle=game.units
      .filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type!=='worker'&&unit.type!=='transport'&&unit.embarkedOn===null&&unit.buildingId===undefined&&unit.shelteredIn===undefined&&unit.target===null&&unit.targetId===null&&!unit.patrol&&!unit.guardPoint&&!unit.demolishTarget&&!unit.attackMove&&unit.behavior!=='defense'&&!unit.airParked&&unit.carrierId===undefined)
      .sort((a,b)=>a.id-b.id)
    if(!idle.length){toast('目前沒有閒置作戰部隊（原地待命、巡邏、守衛中的不算閒置）');return}
    const current=idle.findIndex(unit=>unit.id===lastIdleCombatCycleId)
    const next=idle[(current+(event.shiftKey?-1:1)+idle.length)%idle.length]
    lastIdleCombatCycleId=next.id
    game.selected=new Set([next.id])
    jumpCameraTo({x:next.x,y:next.y,zoom:renderer.camera.zoom})
    toast(`閒置作戰部隊 ${idle.indexOf(next)+1}／${idle.length}：${UNIT_NAMES[next.type]}，已選取並移動鏡頭（R 下一個、Shift+R 上一個）`)
    updateHud()
  }
})
if(pauseHelp&&!pauseHelp.textContent?.includes('鏡頭書籤')){
  pauseHelp.textContent+='快速定位：Shift+5～8 把目前鏡頭存成書籤，按 5～8 跳回（Alt+5～8 清除），按 ` 回到跳轉前的位置；E 依序跳到生產建築（佇列空的先，Shift+E 往回），R 依序跳到閒置作戰部隊（Shift+R 往回）。'
}

// 第 29 輪：路徑點佇列（不新增按鈕）
// 部隊繞路避開敵軍、或先去一個點再轉進下一個點時，原本要盯著
// 部隊到達後再下一次命令；Shift+右鍵已是攻擊移動，不能拿來排隊。
// 改為 Alt+右鍵把目的地加入路徑點佇列（Alt+Shift+右鍵為攻擊移動
// 路徑點），主戰場與小地圖都可用；部隊全員閒置時自動依序前往
// 下一點。同一支部隊最多排 8 點，不同選取各自排隊互不干擾。
// 一般右鍵下新命令會清掉該部隊的佇列，舊佇列不會之後突然執行；
// 原地待命、巡邏、守衛、拆除、採集、施工中的部隊不算閒置，
// 佇列會等它們忙完。單位陣亡自動剔除，全員陣亡佇列取消；
// 新戰局自動清除，暫停與重播時不執行。佇列是本機狀態，實際命令
// 沿用既有 command 動作，線上同步格式不變。空軍航線由飛行系統
// 管理，不加入佇列。
type WaypointOrder={x:number;y:number;mode:'move'|'attack-move'}
type WaypointQueue={ids:number[];points:WaypointOrder[];issued:number}
const waypointQueues=new Map<string,WaypointQueue>()
let waypointGame:unknown=null
function waypointUnitIdle(unit:UnitState){
  return unit.hp>0&&unit.target===null&&unit.targetId===null&&unit.harvestId===null
    &&unit.embarkedOn===null&&unit.boardTargetId===null&&unit.buildingId===undefined
    &&unit.shelteredIn===undefined&&!unit.patrol&&!unit.guardPoint&&!unit.demolishTarget
    &&!unit.attackMove&&unit.behavior!=='defense'&&unit.healingTargetId===undefined
    &&unit.repairBuildingId===undefined&&!unit.airParked&&unit.carrierId===undefined
}
function waypointSelectedUnits(){
  if(!game)return[]
  return game.units.filter(unit=>game!.selected.has(unit.id)&&unit.team===playerTeam&&unit.hp>0&&UNIT[unit.type].domain!=='air'&&unit.embarkedOn===null&&unit.buildingId===undefined&&unit.shelteredIn===undefined)
}
window.addEventListener('contextmenu',event=>{
  if(!(event.target instanceof Node)||!canvas.contains(event.target))return
  if(!game||!started||paused||replayMode||battleHolding||panMoved||dragging)return
  if(game!==waypointGame){waypointGame=game;waypointQueues.clear()}
  if(buildMode||nuclearStrikePending)return
  const units=waypointSelectedUnits()
  if(!units.length)return
  const ids=units.map(unit=>unit.id).sort((a,b)=>a-b)
  const key=ids.join(',')
  if(!event.altKey){
    // 一般右鍵是新命令：清掉這支部隊排隊中的路徑點，不攔截原命令。
    if(waypointQueues.delete(key))toast('已清除這支部隊排隊中的路徑點，改執行新命令')
    return
  }
  if(patrolCommandPending||guardCommandPending||demolishCommandPending)return
  event.preventDefault();event.stopPropagation()
  const onMinimap=renderer.minimapContains(event.clientX,event.clientY)
  const point=onMinimap?minimapWorldPoint(event.clientX,event.clientY):eventPoint(event)
  const queue=waypointQueues.get(key)??{ids,points:[],issued:0}
  if(queue.points.length>=8){toast('路徑點佇列已滿（最多 8 點）：等部隊走完，或用一般右鍵下新命令清除佇列');return}
  const mode=event.shiftKey?'attack-move':'move'
  queue.points.push({x:point.x,y:point.y,mode})
  waypointQueues.set(key,queue)
  feedbackAtDestination(point.x,point.y,mode)
  const total=queue.issued+queue.points.length
  toast(`已加入路徑點 ${total}／${total}（${mode==='attack-move'?'攻擊移動':'移動'}${onMinimap?'，小地圖':''}）：部隊閒置時依序前往，Alt+右鍵再加下一點，一般右鍵清除佇列`)
},true)
window.setInterval(()=>{
  if(!game||!started||paused||replayMode||battleHolding)return
  if(game!==waypointGame){waypointGame=game;waypointQueues.clear();return}
  if(game.winner!==null||game.draw)return
  for(const [key,queue] of [...waypointQueues]){
    const alive=queue.ids
      .map(id=>game!.units.find(unit=>unit.id===id&&unit.team===playerTeam&&unit.hp>0))
      .filter((unit):unit is UnitState=>Boolean(unit))
    if(!alive.length){waypointQueues.delete(key);continue}
    if(!queue.points.length){waypointQueues.delete(key);continue}
    if(!alive.every(waypointUnitIdle))continue
    const point=queue.points.shift()!
    queue.issued+=1
    const total=queue.issued+queue.points.length
    act({kind:'command',x:point.x,y:point.y,ids:alive.map(unit=>unit.id),mode:point.mode},(ok,reason)=>{
      if(!ok){queue.points=[];waypointQueues.delete(key);toast(`路徑點命令未能送出，佇列已取消${reason?`：${reason}`:''}`)}
    })
    feedbackAtDestination(point.x,point.y,point.mode)
    toast(queue.points.length?`前往路徑點 ${queue.issued}／${total}（${point.mode==='attack-move'?'攻擊移動':'移動'}），後面還有 ${queue.points.length} 點`:`前往最後一個路徑點 ${queue.issued}／${total}（${point.mode==='attack-move'?'攻擊移動':'移動'}）`)
    if(!queue.points.length)waypointQueues.delete(key)
  }
},400)
if(pauseHelp&&!pauseHelp.textContent?.includes('路徑點佇列')){
  pauseHelp.textContent+='路徑點佇列：選取部隊後 Alt+右鍵把目的地排進佇列（Alt+Shift+右鍵為攻擊移動路徑點，小地圖也可用），部隊閒置時依序前往，最多 8 點；一般右鍵下新命令會清除佇列。'
}

// 第 30 輪：受損巡覽與重傷選取（不新增按鈕）
// 多線交戰後，受損單位散在地圖各處，選取資訊只看得到目前選到的
// 一個，想撤退重傷部隊或確認哪座建築快倒了，要逐一框選檢查。
// 改為 T 依耐久比例由低到高巡覽己方受損單位與完工建築（選取並
// 移動鏡頭，提示耐久與傷勢等級），Shift+T 往回；F 一次選取全部
// 耐久不超過一半的己方單位方便撤退或等待治療，Shift+F 一次選取
// 耐久不超過一半的己方完工建築方便查看防線。名單每次按鍵重新
// 計算，陣亡或修復完成的自動剔除；登船、防空洞中與施工中的
// 單位不列入單位選取，未完工建築不列入。全部是本機選取與鏡頭
// 狀態，不下命令、不影響平衡與同步格式；暫停、重播、輸入框與
// 對話框中不觸發。
type DamagedEntity={id:number;name:string;x:number;y:number;hp:number;maxHp:number;ratio:number;kind:'unit'|'building'}
let damagedCycleGame:unknown=null
let lastDamagedCycleId=0
function damagedEntities():DamagedEntity[]{
  if(!game)return[]
  const units=game.units
    .filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.hp<unit.maxHp&&unit.embarkedOn===null&&unit.buildingId===undefined&&unit.shelteredIn===undefined)
    .map(unit=>({id:unit.id,name:UNIT_NAMES[unit.type],x:unit.x,y:unit.y,hp:unit.hp,maxHp:unit.maxHp,ratio:unit.hp/unit.maxHp,kind:'unit' as const}))
  const buildings=game.buildings
    .filter(building=>building.team===playerTeam&&building.hp>0&&building.hp<building.maxHp&&building.progress>=1)
    .map(building=>({id:building.id,name:BUILDING_NAMES[building.type],x:building.x,y:building.y,hp:building.hp,maxHp:building.maxHp,ratio:building.hp/building.maxHp,kind:'building' as const}))
  return[...units,...buildings].sort((a,b)=>a.ratio-b.ratio||a.id-b.id)
}
function damagedSeverity(ratio:number){
  return ratio<=.35?'重傷':ratio<=.7?'受損':'輕傷'
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='t'&&key!=='f')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==damagedCycleGame){damagedCycleGame=game;lastDamagedCycleId=0}
  const damaged=damagedEntities()
  if(key==='t'){
    if(!damaged.length){toast('目前沒有受損的己方單位或完工建築');return}
    const current=damaged.findIndex(entity=>entity.id===lastDamagedCycleId)
    const next=damaged[(current+(event.shiftKey?-1:1)+damaged.length)%damaged.length]
    lastDamagedCycleId=next.id
    game.selected=new Set([next.id])
    renderer.center(next.x,next.y)
    toast(`受損巡覽 ${damaged.indexOf(next)+1}／${damaged.length}：${next.name}（${next.kind==='building'?'建築':'單位'}，耐久 ${Math.ceil(next.hp)}／${Math.ceil(next.maxHp)}，${Math.round(next.ratio*100)}%，${damagedSeverity(next.ratio)}），T 下一個、Shift+T 上一個`)
  }else{
    const kind=event.shiftKey?'building':'unit'
    const critical=damaged.filter(entity=>entity.kind===kind&&entity.ratio<=.5)
    if(!critical.length){toast(event.shiftKey?'目前沒有耐久不超過一半的己方完工建築':'目前沒有耐久不超過一半的己方單位');return}
    game.selected=new Set(critical.map(entity=>entity.id))
    const worst=critical[0]
    toast(event.shiftKey
      ?`已選取 ${critical.length} 座重傷建築（最嚴重：${worst.name}，耐久 ${Math.round(worst.ratio*100)}%）；按 T 逐一查看，按 End 跳到選取中心`
      :`已選取 ${critical.length} 個重傷單位（最嚴重：${worst.name}，耐久 ${Math.round(worst.ratio*100)}%），可右鍵撤退或等待治療；按 End 跳到選取中心`)
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('受損巡覽')){
  pauseHelp.textContent+='受損巡覽：按 T 依耐久由低到高逐一跳到受損的己方單位與完工建築（Shift+T 往回）；按 F 一次選取全部耐久不超過一半的己方單位方便撤退，Shift+F 一次選取耐久不超過一半的己方完工建築。'
}

// 第 31 輪：海運巡覽與載員管理（不新增按鈕）
// 群島與海峽地圖上，運輸船載了陸軍後散在海上，選取資訊只看得到
// 目前選到的那一艘，想知道哪艘載滿了要靠岸卸載、哪艘是空船可以
// 回來接人，要逐一點擊檢查，載員被遺忘在海上也很常見。改為 N 依
// 載員多者先巡覽己方運輸船（選取並移動鏡頭，提示載員組成、耐久
// 與航行狀態），Shift+N 往回；B 一次選取全部載有陸軍的運輸船，
// Shift+B 一次選取全部空船方便回來接人。名單每次按鍵重新計算，
// 沉沒或卸載完成的自動校正，新戰局巡覽位置自動重置。全部是本機
// 選取與鏡頭狀態，不下命令、不影響平衡與同步格式；暫停、重播、
// 輸入框與對話框中不觸發。
type TransportInfo={ship:UnitState;passengers:UnitState[]}
let transportCycleGame:unknown=null
let lastTransportCycleId=0
function ownTransports():TransportInfo[]{
  if(!game)return[]
  return game.units
    .filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='transport'&&unit.embarkedOn===null)
    .map(ship=>({ship,passengers:game!.units.filter(unit=>unit.embarkedOn===ship.id&&unit.hp>0)}))
    .sort((a,b)=>b.passengers.length-a.passengers.length||a.ship.id-b.ship.id)
}
function passengerSummary(passengers:UnitState[]){
  if(!passengers.length)return'空船'
  const counts=new Map<string,number>()
  for(const passenger of passengers)counts.set(UNIT_NAMES[passenger.type],(counts.get(UNIT_NAMES[passenger.type])??0)+1)
  return [...counts].map(([name,count])=>`${name}×${count}`).join('、')
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='n'&&key!=='b')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==transportCycleGame){transportCycleGame=game;lastTransportCycleId=0}
  const transports=ownTransports()
  if(key==='n'){
    if(!transports.length){toast('目前沒有己方運輸船（在船塢訓練後，按 N 巡覽）');return}
    const current=transports.findIndex(info=>info.ship.id===lastTransportCycleId)
    const next=transports[(current+(event.shiftKey?-1:1)+transports.length)%transports.length]
    lastTransportCycleId=next.ship.id
    game.selected=new Set([next.ship.id])
    renderer.center(next.ship.x,next.ship.y)
    const sailing=next.ship.target!==null||next.ship.targetId!==null
    toast(`海運巡覽 ${transports.indexOf(next)+1}／${transports.length}：運輸船載員 ${next.passengers.length}／4（${passengerSummary(next.passengers)}），耐久 ${Math.round(next.ship.hp/next.ship.maxHp*100)}%，${sailing?'航行中':'待命'}${next.passengers.length?'；靠岸後右鍵點陸地卸載':'；選陸軍右鍵點船登船'}，N 下一艘、Shift+N 上一艘`)
  }else{
    const loaded=transports.filter(info=>info.passengers.length>0)
    const empty=transports.filter(info=>info.passengers.length===0)
    if(event.shiftKey){
      if(!empty.length){toast(transports.length?'目前沒有空的運輸船（全部都載有陸軍，按 B 選取）':'目前沒有己方運輸船');return}
      game.selected=new Set(empty.map(info=>info.ship.id))
      toast(`已選取 ${empty.length} 艘空的運輸船，可右鍵開回岸邊接人；按 N 逐一查看，按 End 跳到選取中心`)
    }else{
      if(!loaded.length){toast(transports.length?'目前沒有載有陸軍的運輸船（空船按 Shift+B 選取）':'目前沒有己方運輸船');return}
      const totalPassengers=loaded.reduce((sum,info)=>sum+info.passengers.length,0)
      game.selected=new Set(loaded.map(info=>info.ship.id))
      toast(`已選取 ${loaded.length} 艘載有陸軍的運輸船（共載 ${totalPassengers} 名），靠岸後右鍵點陸地卸載；按 N 逐一查看，按 End 跳到選取中心`)
    }
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('海運巡覽')){
  pauseHelp.textContent+='海運巡覽：按 N 依載員多者先逐一跳到己方運輸船（Shift+N 往回），提示載員組成與航行狀態；按 B 一次選取全部載有陸軍的運輸船，Shift+B 一次選取全部空船回來接人。'
}

// 第 32 輪：施工與避難巡覽（不新增按鈕）
// 建築蓋到一半施工的拓荒者被調走或陣亡，工地就停在那裡，
// 選取資訊看不到哪幾座還沒完工、哪座已經停工；空襲時躲進
// 防空洞的拓荒者，警報解除後也常被忘在洞裡不再採集。改為
// C 依完工進度由低到高巡覽己方未完工建築（選取並移動鏡頭，
// 提示進度、施工人數與預估剩餘時間，停工的明說補救方法），
// Shift+C 往回；V 依避難人數多者先巡覽有人避難的防空洞
// （選取防空洞本身，指令區就會出現既有的「撤出避難人員」），
// Shift+V 往回。名單每次按鍵重新計算，完工、被摧毀或撤出
// 完成的自動校正，新戰局巡覽位置自動重置。全部是本機選取與
// 鏡頭狀態，不下命令、不影響平衡與同步格式；暫停、重播、
// 輸入框與對話框中不觸發。
type ConstructionInfo={building:BuildingState;workers:number}
let constructionCycleGame:unknown=null
let lastConstructionCycleId=0
function ownConstructions():ConstructionInfo[]{
  if(!game)return[]
  return game.buildings
    .filter(building=>building.team===playerTeam&&building.hp>0&&building.progress<1)
    .map(building=>({building,workers:game!.units.filter(unit=>unit.buildingId===building.id&&unit.hp>0&&unit.embarkedOn===null).length}))
    .sort((a,b)=>a.building.progress-b.building.progress||a.building.id-b.building.id)
}
type ShelterInfo={shelter:BuildingState;occupants:number}
let shelterCycleGame:unknown=null
let lastShelterCycleId=0
function ownOccupiedShelters():ShelterInfo[]{
  if(!game)return[]
  return game.buildings
    .filter(building=>building.team===playerTeam&&building.hp>0&&building.type==='shelter'&&building.progress>=1)
    .map(shelter=>({shelter,occupants:game!.units.filter(unit=>unit.shelteredIn===shelter.id&&unit.hp>0).length}))
    .filter(info=>info.occupants>0)
    .sort((a,b)=>b.occupants-a.occupants||a.shelter.id-b.shelter.id)
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='c'&&key!=='v')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(key==='c'){
    if(game!==constructionCycleGame){constructionCycleGame=game;lastConstructionCycleId=0}
    const constructions=ownConstructions()
    if(!constructions.length){toast('目前沒有未完工的己方建築');return}
    const current=constructions.findIndex(info=>info.building.id===lastConstructionCycleId)
    const next=constructions[(current+(event.shiftKey?-1:1)+constructions.length)%constructions.length]
    lastConstructionCycleId=next.building.id
    game.selected=new Set([next.building.id])
    renderer.center(next.building.x,next.building.y)
    const progress=Math.floor(next.building.progress*100)
    const remaining=next.workers?Math.ceil((1-next.building.progress)*BUILDING[next.building.type].buildTime/next.workers):0
    toast(`施工巡覽 ${constructions.indexOf(next)+1}／${constructions.length}：${BUILDING_NAMES[next.building.type]}完工 ${progress}%，${next.workers?`${next.workers} 名拓荒者施工中，約再 ${remaining} 秒完工`:'目前停工，沒有拓荒者在施工；選拓荒者右鍵點它即可繼續施工'}，C 下一座、Shift+C 上一座`)
  }else{
    if(game!==shelterCycleGame){shelterCycleGame=game;lastShelterCycleId=0}
    const shelters=ownOccupiedShelters()
    if(!shelters.length){toast('目前沒有拓荒者躲在防空洞裡');return}
    const current=shelters.findIndex(info=>info.shelter.id===lastShelterCycleId)
    const next=shelters[(current+(event.shiftKey?-1:1)+shelters.length)%shelters.length]
    lastShelterCycleId=next.shelter.id
    game.selected=new Set([next.shelter.id])
    renderer.center(next.shelter.x,next.shelter.y)
    const totalOccupants=shelters.reduce((sum,info)=>sum+info.occupants,0)
    toast(`避難巡覽 ${shelters.indexOf(next)+1}／${shelters.length}：這座防空洞有 ${next.occupants}／8 人避難（全部共 ${totalOccupants} 人），警報解除後按指令區「撤出避難人員」讓他們回去工作，V 下一座、Shift+V 上一座`)
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('施工巡覽')){
  pauseHelp.textContent+='施工巡覽：按 C 依完工進度由低到高逐一跳到未完工的己方建築（Shift+C 往回），提示施工人數、預估完工時間與停工補救方法；按 V 逐一跳到有人避難的防空洞（Shift+V 往回），選取後按指令區「撤出避難人員」讓拓荒者回去工作。'
}

// 第 33 輪：採集巡覽與經濟總覽（不新增按鈕）
// 拓荒者散在各資源點採集，哪個礦脈／林地快採完、每種資源各有
// 幾人在採，選取資訊與上方資源列都看不出來，資源點耗盡後工人才
// 閒置在原地才被發現。改為 Y 依剩餘比例由低到高巡覽己方正在
// 採集的資源點（快耗盡的先，選取在該點採集的拓荒者並移動鏡頭，
// 提示剩餘量、採集人數與攜帶量，會再生長的明說），Shift+Y 往回；
// U 一次看經濟總覽（每種資源採集人數與目前存量、攜帶運送中總量），
// Shift+U 一次選取全部採集中拓荒者。名單每次按鍵重新計算，耗盡或
// 改派的自動校正，新戰局巡覽位置自動重置。全部是本機選取與鏡頭
// 狀態，不下命令、不影響平衡與同步格式；暫停、重播、輸入框與
// 對話框中不觸發。
type HarvestSite={nodeId:number;resource:Resource;x:number;y:number;amount:number;maxAmount:number;ratio:number;workers:UnitState[];regrowth:boolean;sourceName:string|null}
let harvestCycleGame:unknown=null
let lastHarvestCycleNodeId=0
function ownHarvestSites():HarvestSite[]{
  if(!game)return[]
  const byNode=new Map<number,UnitState[]>()
  for(const unit of game.units){
    if(unit.team!==playerTeam||unit.type!=='worker'||unit.hp<=0||unit.harvestId===null||unit.embarkedOn!==null||unit.buildingId!==undefined||unit.shelteredIn!==undefined)continue
    const workers=byNode.get(unit.harvestId)??[]
    workers.push(unit);byNode.set(unit.harvestId,workers)
  }
  const sites:HarvestSite[]=[]
  for(const [nodeId,workers] of byNode){
    const node=game.nodes.find(item=>item.id===nodeId)
    if(!node)continue
    const source=node.sourceBuildingId!==undefined?game.buildings.find(building=>building.id===node.sourceBuildingId):undefined
    sites.push({nodeId,resource:node.type,x:node.x,y:node.y,amount:node.amount,maxAmount:node.maxAmount,ratio:node.maxAmount>0?node.amount/node.maxAmount:0,workers,regrowth:Boolean(node.regrowthRate),sourceName:source?BUILDING_NAMES[source.type]:null})
  }
  return sites.sort((a,b)=>a.ratio-b.ratio||a.nodeId-b.nodeId)
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='y'&&key!=='u')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==harvestCycleGame){harvestCycleGame=game;lastHarvestCycleNodeId=0}
  const sites=ownHarvestSites()
  if(key==='y'){
    if(!sites.length){toast('目前沒有拓荒者在採集：選拓荒者右鍵點資源點開始採集，閒置拓荒者按 . 尋找');return}
    const current=sites.findIndex(site=>site.nodeId===lastHarvestCycleNodeId)
    const next=sites[(current+(event.shiftKey?-1:1)+sites.length)%sites.length]
    lastHarvestCycleNodeId=next.nodeId
    game.selected=new Set(next.workers.map(unit=>unit.id))
    renderer.center(next.x,next.y)
    const carrying=next.workers.reduce((sum,unit)=>sum+unit.carrying,0)
    toast(`採集巡覽 ${sites.indexOf(next)+1}／${sites.length}：${RESOURCE_NAMES[next.resource]}${next.sourceName?`（${next.sourceName}）`:''}剩 ${Math.floor(next.amount)}／${Math.floor(next.maxAmount)}（${Math.round(next.ratio*100)}%${next.ratio<=.15&&!next.regrowth?'，快耗盡了，記得改派拓荒者':''}${next.regrowth?'，會慢慢再生長':''}），${next.workers.length} 名拓荒者採集中${carrying>0?`，攜帶 ${Math.floor(carrying)} 運送中`:''}，Y 下一處、Shift+Y 上一處`)
  }else if(event.shiftKey){
    const workers=sites.flatMap(site=>site.workers)
    if(!workers.length){toast('目前沒有拓荒者在採集，無法選取');return}
    game.selected=new Set(workers.map(unit=>unit.id))
    toast(`已選取全部 ${workers.length} 名採集中拓荒者（分布在 ${sites.length} 處資源點）；按 Y 逐一查看，按 End 跳到選取中心`)
  }else{
    const parts=(Object.keys(RESOURCE_NAMES) as Resource[]).map(resource=>{
      const count=sites.filter(site=>site.resource===resource).reduce((sum,site)=>sum+site.workers.length,0)
      return `${RESOURCE_NAMES[resource]} ${count} 人（存量 ${Math.floor(game!.wallets[playerTeam][resource])}）`
    })
    const totalWorkers=sites.reduce((sum,site)=>sum+site.workers.length,0)
    const carrying=sites.reduce((sum,site)=>sum+site.workers.reduce((inner,unit)=>inner+unit.carrying,0),0)
    toast(totalWorkers?`經濟總覽：${parts.join('、')}；共 ${totalWorkers} 名拓荒者在 ${sites.length} 處採集，攜帶 ${Math.floor(carrying)} 運送中。按 Y 逐一查看採集點，Shift+U 選取全部採集中拓荒者`:`經濟總覽：目前沒有拓荒者在採集；存量 ${parts.map(part=>part.replace(/ \d+ 人/,'')).join('、')}。選拓荒者右鍵點資源點開始採集`)
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('採集巡覽')){
  pauseHelp.textContent+='採集巡覽：按 Y 依剩餘比例由低到高逐一跳到正在採集的資源點（快耗盡的先，Shift+Y 往回），提示剩餘量與採集人數；按 U 看經濟總覽（每種資源採集人數與存量），Shift+U 一次選取全部採集中拓荒者。'
}

// 第 34 輪：空軍巡覽與空軍總覽（不新增按鈕）
// 空軍有出擊續航、返航、機場整補與 B-2 停放四種狀態，但選取
// 資訊只看得到單一架飛機，整補快完成、續航快耗盡或 B-2 停在
// 機場旁忘了起飛，都要逐一點擊才發現。改為 X 依「停放、整補
// 即將完成、返航、續航即將耗盡」的順序巡覽己方空軍（選取並
// 移動鏡頭，提示機型、耐久與目前狀態），Shift+X 往回；Z 一次
// 看空軍總覽（各機型與各狀態數量、下一架整補完成時間），
// Shift+Z 一次選取全部可下令空軍（出擊中與停放中，不含返航
// 與整補中）。名單每次按鍵重新計算，被擊落的自動校正，新戰局
// 巡覽位置自動重置。全部是本機選取與鏡頭狀態，不下命令、不
// 影響平衡與同步格式；暫停、重播、輸入框與對話框中不觸發。
type AirStateKind='parked'|'service'|'returning'|'sortie'
type AirInfo={unit:UnitState;kind:AirStateKind;seconds:number}
let airCycleGame:unknown=null
let lastAirCycleId=0
function ownAirUnits():AirInfo[]{
  if(!game)return[]
  const rank:Record<AirStateKind,number>={parked:0,service:1,returning:2,sortie:3}
  return game.units
    .filter(unit=>unit.team===playerTeam&&unit.hp>0&&UNIT[unit.type].domain==='air')
    .map(unit=>{
      if(unit.airParked)return{unit,kind:'parked' as const,seconds:0}
      if(unit.airServiceRemaining!==undefined)return{unit,kind:'service' as const,seconds:unit.airServiceRemaining}
      if(unit.airReturning||unit.carrierState==='returning')return{unit,kind:'returning' as const,seconds:0}
      return{unit,kind:'sortie' as const,seconds:unit.airFlightRemaining??AIR_SORTIE_SECONDS[unit.type]??0}
    })
    .sort((a,b)=>rank[a.kind]-rank[b.kind]||a.seconds-b.seconds||a.unit.id-b.unit.id)
}
function airStateText(info:AirInfo):string{
  if(info.kind==='parked')return'停在機場旁尚未起飛；選取後按指令區「B-2 起飛」'
  if(info.kind==='service')return`機場整補中，約再 ${Math.ceil(info.seconds)} 秒可再次出擊`
  if(info.kind==='returning'){
    if(info.unit.type==='carrier-plane')return'返艦整補中'
    const hasAirfield=game!.buildings.some(building=>building.team===playerTeam&&building.type==='airfield'&&building.hp>0&&building.progress>=1)
    return hasAirfield?'返航整補中':'返航中，但目前沒有可用機場，記得重建機場'
  }
  return`出擊中，續航約剩 ${Math.ceil(info.seconds)} 秒${info.seconds<=15?'，快耗盡了，即將自動返航':''}`
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='x'&&key!=='z')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==airCycleGame){airCycleGame=game;lastAirCycleId=0}
  const planes=ownAirUnits()
  if(!planes.length){toast('目前沒有己方空軍：進入新能源時代建造機場後，可生產偵察機、截擊機與轟炸機');return}
  if(key==='x'){
    const current=planes.findIndex(info=>info.unit.id===lastAirCycleId)
    const next=planes[(current+(event.shiftKey?-1:1)+planes.length)%planes.length]
    lastAirCycleId=next.unit.id
    game.selected=new Set([next.unit.id])
    renderer.center(next.unit.x,next.unit.y)
    toast(`空軍巡覽 ${planes.indexOf(next)+1}／${planes.length}：${UNIT_NAMES[next.unit.type]}耐久 ${Math.round(next.unit.hp/next.unit.maxHp*100)}%，${airStateText(next)}，X 下一架、Shift+X 上一架`)
  }else if(event.shiftKey){
    const ready=planes.filter(info=>info.kind==='sortie'||info.kind==='parked')
    if(!ready.length){toast('目前沒有可下令的空軍：全部都在返航或整補中，按 X 逐一查看、Z 看總覽');return}
    game.selected=new Set(ready.map(info=>info.unit.id))
    const parked=ready.filter(info=>info.kind==='parked').length
    toast(`已選取全部 ${ready.length} 架可下令空軍（出擊中 ${ready.length-parked} 架${parked?`、停放中 ${parked} 架，停放的 B-2 需單獨選取按「B-2 起飛」`:''}）；按 End 跳到選取中心`)
  }else{
    const byType=new Map<string,number>()
    for(const info of planes)byType.set(UNIT_NAMES[info.unit.type],(byType.get(UNIT_NAMES[info.unit.type])??0)+1)
    const count=(kind:AirStateKind)=>planes.filter(info=>info.kind===kind).length
    const nextService=planes.filter(info=>info.kind==='service').sort((a,b)=>a.seconds-b.seconds)[0]
    toast(`空軍總覽：共 ${planes.length} 架（${[...byType].map(([name,n])=>`${name}×${n}`).join('、')}）；出擊中 ${count('sortie')}、返航中 ${count('returning')}、整補中 ${count('service')}${nextService?`（下一架約 ${Math.ceil(nextService.seconds)} 秒後完成）`:''}、停放中 ${count('parked')}${count('parked')?'（記得讓停放的 B-2 起飛）':''}。按 X 逐一查看，Shift+Z 選取全部可下令空軍`)
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('空軍巡覽')){
  pauseHelp.textContent+='空軍巡覽：按 X 依停放、整補即將完成、返航、續航即將耗盡的順序逐一跳到己方空軍（Shift+X 往回），提示機型、耐久與狀態；按 Z 看空軍總覽（各機型與各狀態數量），Shift+Z 一次選取全部可下令空軍。'
}

// 第 35 輪：生產與研究進度（不新增按鈕）
// 生產佇列、科技研究、時代升級與核彈製造各有自己的進度，但
// 畫面上要逐一選取建築或打開指令區才看得到哪個快完成、還要等
// 多久，部隊補充與科技時機容易抓不準。改為 O 依「下一名即將
// 完成」由快到慢巡覽己方生產中的建築（選取並移動鏡頭，提示
// 佇列組成、下一名剩餘秒數與整條佇列預估時間），Shift+O 往回；
// I 一次看進度總覽（研究／時代升級／核彈製造／生產佇列的剩餘
// 時間與最快完成者），Shift+I 直接跳到最快完成的生產建築。
// 名單每次按鍵重新計算，完成或被摧毀的自動校正，新戰局巡覽
// 位置自動重置。全部是本機選取與鏡頭狀態，不下命令、不影響
// 平衡與同步格式；暫停、重播、輸入框與對話框中不觸發。
let progressCycleGame:unknown=null
let lastProgressCycleId=0
function ownBusyProducers(){
  if(!game)return[]
  const homes=new Set(Object.values(UNIT).map(unit=>unit.home))
  return game.buildings
    .filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&homes.has(building.type)&&building.queue.length>0)
    .sort((a,b)=>a.queue[0].remaining-b.queue[0].remaining||a.id-b.id)
}
function progressParts():string[]{
  if(!game)return[]
  const parts:string[]=[]
  const research=game.researchQueue[playerTeam]
  if(research)parts.push(`研究「${TECHNOLOGIES[research.tech].name}」約剩 ${Math.ceil(research.remaining)} 秒（${Math.round((1-research.remaining/research.total)*100)}%）`)
  const era=game.eraQueue[playerTeam]
  if(era)parts.push(`升級${ERAS[era.target]}約剩 ${Math.ceil(era.remaining)} 秒（${Math.round((1-era.remaining/era.total)*100)}%）`)
  const bomb=game.nuclearBombQueue[playerTeam]
  if(bomb)parts.push(`核彈製造約剩 ${Math.ceil(bomb.remaining)} 秒（${Math.round((1-bomb.remaining/bomb.total)*100)}%）`)
  return parts
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='o'&&key!=='i')||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==progressCycleGame){progressCycleGame=game;lastProgressCycleId=0}
  const producers=ownBusyProducers()
  if(key==='o'){
    if(!producers.length){toast('目前沒有生產中的建築：按 E 逐一查看生產建築，佇列空的可以補產');return}
    const current=producers.findIndex(building=>building.id===lastProgressCycleId)
    const next=producers[(current+(event.shiftKey?-1:1)+producers.length)%producers.length]
    lastProgressCycleId=next.id
    game.selected=new Set([next.id])
    renderer.center(next.x,next.y)
    const byType=new Map<string,number>()
    for(const item of next.queue)byType.set(UNIT_NAMES[item.type],(byType.get(UNIT_NAMES[item.type])??0)+1)
    const totalSeconds=next.queue.reduce((sum,item)=>sum+item.remaining,0)
    toast(`生產巡覽 ${producers.indexOf(next)+1}／${producers.length}：${BUILDING_NAMES[next.type]}佇列 ${[...byType].map(([name,n])=>`${name}×${n}`).join('、')}，下一名${UNIT_NAMES[next.queue[0].type]}約 ${Math.ceil(next.queue[0].remaining)} 秒後完成，整條佇列約 ${Math.ceil(totalSeconds)} 秒，O 下一座、Shift+O 上一座`)
  }else if(event.shiftKey){
    const soonest=producers[0]
    if(!soonest){
      const parts=progressParts()
      toast(parts.length?`目前沒有生產中的建築；進行中：${parts.join('；')}`:'目前沒有任何生產、研究或升級在進行：按 E 查看生產建築補產')
      return
    }
    lastProgressCycleId=soonest.id
    game.selected=new Set([soonest.id])
    renderer.center(soonest.x,soonest.y)
    toast(`最快完成：${BUILDING_NAMES[soonest.type]}的${UNIT_NAMES[soonest.queue[0].type]}約 ${Math.ceil(soonest.queue[0].remaining)} 秒後完成（佇列共 ${soonest.queue.length} 名）；按 O 逐一查看生產建築`)
  }else{
    const parts=progressParts()
    const queued=producers.reduce((sum,building)=>sum+building.queue.length,0)
    const soonest=producers[0]
    if(soonest)parts.push(`生產佇列共 ${queued} 名分布在 ${producers.length} 座建築，最快的是${BUILDING_NAMES[soonest.type]}的${UNIT_NAMES[soonest.queue[0].type]}約 ${Math.ceil(soonest.queue[0].remaining)} 秒`)
    toast(parts.length?`進度總覽：${parts.join('；')}。按 O 逐一查看生產建築，Shift+I 跳到最快完成的建築`:'進度總覽：目前沒有任何生產、研究或升級在進行。按 E 查看生產建築補產，或在指令區研究科技、升級時代')
  }
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('生產巡覽')){
  pauseHelp.textContent+='生產巡覽：按 O 依下一名即將完成的順序逐一跳到生產中的建築（Shift+O 往回），提示佇列組成與剩餘時間；按 I 看進度總覽（研究、時代升級、核彈製造與生產佇列），Shift+I 跳到最快完成的生產建築。'
}

// 第 36 輪：集合點檢查與人口總覽（不新增按鈕）
// 生產建築的集合點（新兵出生後自動前往的位置）目前只能逐一
// 選取建築，在選取資訊看到一組座標，根本看不出集合點實際在
// 哪裡；忘了設定集合點的建築，新兵就留在建築旁邊，戰線補充
// 容易斷掉。人口也一樣：生產佇列會先佔人口名額，畫面上看不
// 出佇列完成後還剩多少名額，常排到一半才發現人口上限不足。
// 改為按 ; 逐一跳到已設定集合點的生產建築（選取建築、鏡頭
// 移到集合點本身，提示距離與佇列幾名會前往），Shift+; 往回；
// Alt+; 看集合點總覽（幾座有／沒有集合點、佇列新兵去向）；
// Shift+' 一次選取全部未設定集合點的生產建築，右鍵點地面即可
// 一次設定；按 ' 看人口總覽（目前人口／上限、佇列佔額、完成
// 後剩餘名額與民居棟數）。名單每次按鍵重新計算，建築被摧毀
// 自動校正，新戰局巡覽位置自動重置。全部是本機選取與鏡頭
// 狀態，不下命令、不影響平衡與同步格式；暫停、重播、輸入框
// 與對話框中不觸發。
let rallyCycleGame:unknown=null
let lastRallyCycleId=0
function ownProducers(){
  if(!game)return[]
  const homes=new Set(Object.values(UNIT).map(unit=>unit.home))
  return game.buildings
    .filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&homes.has(building.type))
    .sort((a,b)=>a.id-b.id)
}
window.addEventListener('keydown',event=>{
  const key=event.key
  if((key!==';'&&key!==':'&&key!=="'"&&key!=='"')||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==rallyCycleGame){rallyCycleGame=game;lastRallyCycleId=0}
  const producers=ownProducers()
  if(key==="'"||key==='"'){
    if(event.altKey)return
    if(key==='"'){
      if(!producers.length){toast('目前沒有生產建築：先建造兵營等生產建築，選取後右鍵點地面即可設定集合點');return}
      const noRally=producers.filter(building=>!building.rallyPoint)
      if(!noRally.length){toast(`全部 ${producers.length} 座生產建築都已設定集合點；按 ; 逐一檢查集合點位置，Alt+; 看總覽`);return}
      game.selected=new Set(noRally.map(building=>building.id))
      const names=[...new Set(noRally.map(building=>BUILDING_NAMES[building.type]))].join('、')
      toast(`已選取 ${noRally.length} 座未設定集合點的生產建築（${names}）：右鍵點地面即可一次為它們設定集合點，新兵出生後會自動前往，不再留在建築旁`)
    }else{
      const population=game.population(playerTeam),cap=game.populationCap(playerTeam)
      const queuedPopulation=game.buildings.filter(building=>building.team===playerTeam).reduce((sum,building)=>sum+building.queue.reduce((queued,item)=>queued+UNIT[item.type].pop,0),0)
      const houses=game.buildings.filter(building=>building.team===playerTeam&&building.progress>=1&&building.type==='house').length
      const spare=cap-population-queuedPopulation
      toast(`人口總覽：目前 ${population}／${cap}，生產佇列還佔 ${queuedPopulation} 個名額，佇列完成後剩 ${spare} 個名額；民居 ${houses} 棟（每棟 +8，主城 +6）${spare<=2?'，快滿了，記得先蓋民居再補兵':''}。按 ; 檢查集合點，Shift+' 選取未設定集合點的生產建築`)
    }
    updateHud()
    return
  }
  if(event.altKey){
    if(!producers.length){toast('目前沒有生產建築：先建造兵營等生產建築，選取後右鍵點地面即可設定集合點');return}
    const withRally=producers.filter(building=>building.rallyPoint)
    const headingToRally=withRally.reduce((sum,building)=>sum+building.queue.length,0)
    const staying=producers.filter(building=>!building.rallyPoint).reduce((sum,building)=>sum+building.queue.length,0)
    toast(`集合點總覽：${producers.length} 座生產建築中 ${withRally.length} 座已設定集合點、${producers.length-withRally.length} 座未設定；佇列中新兵 ${headingToRally} 名出生後會前往集合點，${staying} 名會留在建築旁。按 ; 逐一檢查，Shift+' 選取未設定的建築一次設定`)
    updateHud()
    return
  }
  const withRally=producers.filter(building=>building.rallyPoint)
  if(!withRally.length){
    toast(producers.length?`目前 ${producers.length} 座生產建築都還沒設定集合點：Shift+' 一次選取它們，右鍵點地面即可設定，新兵出生後會自動前往`:'目前沒有生產建築：先建造兵營等生產建築，選取後右鍵點地面即可設定集合點')
    return
  }
  const current=withRally.findIndex(building=>building.id===lastRallyCycleId)
  const next=withRally[(current+(key===':'?-1:1)+withRally.length)%withRally.length]
  lastRallyCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.rallyPoint!.x,next.rallyPoint!.y)
  const distance=Math.round(Math.hypot(next.rallyPoint!.x-next.x,next.rallyPoint!.y-next.y))
  toast(`集合點檢查 ${withRally.indexOf(next)+1}／${withRally.length}：鏡頭已移到${BUILDING_NAMES[next.type]}的集合點（距建築約 ${distance}），${next.queue.length?`佇列 ${next.queue.length} 名新兵出生後會前往這裡`:'目前佇列是空的'}；右鍵點地面可改集合點，; 下一座、Shift+; 上一座`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('集合點檢查')){
  pauseHelp.textContent+='集合點檢查：按 ; 逐一跳到已設定集合點的生產建築（鏡頭移到集合點，Shift+; 往回），Alt+; 看集合點總覽，Shift+\' 一次選取未設定集合點的生產建築、右鍵點地面一次設定；按 \' 看人口總覽（目前人口、佇列佔額與完成後剩餘名額）。'
}

// 第 37 輪：防線巡覽與防線總覽（不新增按鈕）
// 城牆、城門與防禦塔是防線，戰鬥後哪一段被打穿、哪座塔快
// 倒了，原本只能逐一點擊檢查；受損巡覽（T）混在全部單位與
// 建築裡，防線破口不容易單獨看。改為按 Q 依耐久比例由低到
// 高逐一跳到受損的城牆／城門／防禦塔（選取並移動鏡頭，提示
// 耐久與破口警告），Shift+Q 往回；Alt+Q 看防線總覽（各類
// 數量、受損幾座、整體完整度與最弱一座）；按 W 一次選取全部
// 耐久不超過一半的防線建築，方便派部隊守衛破口；Shift+W 一次
// 選取全部防禦塔。名單每次按鍵重新計算，被摧毀自動校正，新
// 戰局巡覽位置自動重置。全部是本機選取與鏡頭狀態，不下命令、
// 不影響平衡與同步格式；暫停、重播、輸入框與對話框中不觸發。
let defenseCycleGame:unknown=null
let lastDefenseCycleId=0
function ownFortifications(){
  if(!game)return[]
  return game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&(building.type==='wall'||building.type==='gate'||building.type==='tower'))
}
window.addEventListener('keydown',event=>{
  const key=event.key.toLowerCase()
  if((key!=='q'&&key!=='w')||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==defenseCycleGame){defenseCycleGame=game;lastDefenseCycleId=0}
  const forts=ownFortifications()
  if(!forts.length){toast('目前沒有己方城牆、城門或防禦塔：選拓荒者在指令區建造城牆與防禦塔，防線受損後按 Q 逐一檢查');return}
  if(key==='w'){
    if(event.altKey)return
    if(event.shiftKey){
      const towers=forts.filter(building=>building.type==='tower')
      if(!towers.length){toast('目前沒有己方防禦塔：選拓荒者在指令區建造防禦塔');return}
      game.selected=new Set(towers.map(building=>building.id))
      const damaged=towers.filter(building=>building.hp<building.maxHp).length
      toast(`已選取全部 ${towers.length} 座防禦塔${damaged?`，其中 ${damaged} 座受損（按 Q 逐一檢查）`:'，全部完好'}`)
    }else{
      const critical=forts.filter(building=>building.hp/building.maxHp<=0.5)
      if(!critical.length){toast(`防線沒有耐久不超過一半的建築（共 ${forts.length} 座）；按 Q 檢查受損防線，Alt+Q 看防線總覽`);return}
      game.selected=new Set(critical.map(building=>building.id))
      const weakest=[...critical].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
      renderer.center(weakest.x,weakest.y)
      toast(`已選取 ${critical.length} 座耐久不超過一半的防線建築，鏡頭移到最弱的${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）：派部隊守衛破口，或準備在後方重建`)
    }
    updateHud()
    return
  }
  if(event.altKey){
    const walls=forts.filter(building=>building.type==='wall').length
    const gates=forts.filter(building=>building.type==='gate').length
    const towers=forts.filter(building=>building.type==='tower').length
    const damaged=forts.filter(building=>building.hp<building.maxHp)
    const integrity=Math.round(forts.reduce((sum,building)=>sum+building.hp,0)/forts.reduce((sum,building)=>sum+building.maxHp,0)*100)
    const weakest=[...forts].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    toast(`防線總覽：城牆 ${walls} 段、城門 ${gates} 座、防禦塔 ${towers} 座，整體完整度 ${integrity}%，受損 ${damaged.length} 座${damaged.length?`，最弱的是${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）`:'，全部完好'}。按 Q 逐一檢查受損防線，W 選取耐久不超過一半者`)
    updateHud()
    return
  }
  const damaged=forts.filter(building=>building.hp<building.maxHp).sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(!damaged.length){toast(`防線全部完好（共 ${forts.length} 座）；Alt+Q 看防線總覽，Shift+W 選取全部防禦塔`);return}
  const current=damaged.findIndex(building=>building.id===lastDefenseCycleId)
  const next=damaged[(current+(event.shiftKey?-1:1)+damaged.length)%damaged.length]
  lastDefenseCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`防線巡覽 ${damaged.indexOf(next)+1}／${damaged.length}：${BUILDING_NAMES[next.type]}耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${ratio<=0.3?'，快被打穿了，派部隊守衛這裡或準備重建':ratio<=0.5?'，已是破口，記得派部隊守衛':''}；Q 下一座、Shift+Q 上一座`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('防線巡覽')){
  pauseHelp.textContent+='防線巡覽：按 Q 依耐久由低到高逐一跳到受損的城牆／城門／防禦塔（Shift+Q 往回），Alt+Q 看防線總覽（數量、完整度與最弱一座）；按 W 一次選取耐久不超過一半的防線建築，Shift+W 選取全部防禦塔。'
}

// 第 38 輪：海軍巡覽與海軍總覽（不新增按鈕）
// 第 31 輪只巡覽運輸船，作戰艦艇（武裝帆船、魚雷艇、戰艦、防空
// 驅逐艦、鐵甲戰艦、航空母艦）散在海上時，哪艘受損、哪艘閒置、
// 航母艦載機還剩幾架待命，原本要逐一點擊才知道。字母鍵已用滿
// （D／S 是鏡頭移動），改用逗號與斜線：按 , 依受損程度由重到輕
// 逐一跳到己方作戰艦艇（Shift+, 往回），提示耐久、狀態（交戰／
// 巡邏／守衛／航行／待命），航母另提示艦載機待命／出擊／整補；
// Alt+, 海軍總覽（各艦種數量、受損幾艘、最弱一艘）；按 / 一次
// 選取全部作戰艦艇，Shift+/ 一次選取耐久不超過一半者。全部是
// 本機選取與鏡頭狀態，不下命令、不影響平衡與同步格式；暫停、
// 重播、輸入框與對話框中不觸發。
const NAVAL_COMBAT:UnitType[]=['gunboat','fastboat','warship','destroyer','armoredship','carrier']
let navalCycleGame:unknown=null,lastNavalCycleId=0
function ownNavalCombat(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&NAVAL_COMBAT.includes(unit.type))
}
function navalStatus(unit:UnitState){
  if(unit.type==='carrier'){
    const sortie=game!.units.filter(other=>other.type==='carrier-plane'&&other.carrierId===unit.id).length
    return `艦載機待命 ${unit.carrierWingReady??0}／出擊 ${sortie}／整補 ${unit.carrierWingServicing?.length??0}`
  }
  if(unit.targetId!==null&&unit.targetId!==undefined)return '交戰中'
  if(unit.patrol)return '巡邏中'
  if(unit.guardPoint)return '守衛中'
  if(unit.target)return '航行中'
  return '待命'
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Comma'&&event.code!=='Slash')return
  if(event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==navalCycleGame){navalCycleGame=game;lastNavalCycleId=0}
  const ships=ownNavalCombat()
  if(!ships.length){toast('目前沒有己方作戰艦艇：在海岸建造船塢後，可生產武裝帆船、魚雷艇與戰艦等艦艇；運輸船按 N 巡覽');return}
  if(event.code==='Slash'){
    if(event.altKey)return
    if(event.shiftKey){
      const critical=ships.filter(unit=>unit.hp/unit.maxHp<=0.5)
      if(!critical.length){toast(`作戰艦艇沒有耐久不超過一半者（共 ${ships.length} 艘）；按 , 逐一檢查，Alt+, 看海軍總覽`);return}
      game.selected=new Set(critical.map(unit=>unit.id))
      const weakest=[...critical].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
      renderer.center(weakest.x,weakest.y)
      toast(`已選取 ${critical.length} 艘耐久不超過一半的作戰艦艇，鏡頭移到最弱的${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）：右鍵撤退回港，或派其他艦艇掩護`)
    }else{
      game.selected=new Set(ships.map(unit=>unit.id))
      const damaged=ships.filter(unit=>unit.hp<unit.maxHp).length
      toast(`已選取全部 ${ships.length} 艘作戰艦艇${damaged?`，其中 ${damaged} 艘受損（按 , 逐一檢查）`:'，全部完好'}；右鍵下令集體移動或攻擊`)
    }
    updateHud()
    return
  }
  if(event.altKey){
    const counts=NAVAL_COMBAT.map(type=>({type,count:ships.filter(unit=>unit.type===type).length})).filter(entry=>entry.count>0)
    const damaged=ships.filter(unit=>unit.hp<unit.maxHp)
    const weakest=[...ships].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    toast(`海軍總覽：${counts.map(entry=>`${UNIT_NAMES[entry.type]} ${entry.count} 艘`).join('、')}，受損 ${damaged.length} 艘${damaged.length?`，最弱的是${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）`:'，全部完好'}。按 , 逐一檢查作戰艦艇，/ 全選艦隊`)
    updateHud()
    return
  }
  const ordered=[...ships].sort((a,b)=>(a.hp/a.maxHp)-(b.hp/b.maxHp)||a.id-b.id)
  const current=ordered.findIndex(unit=>unit.id===lastNavalCycleId)
  const next=ordered[(current+(event.shiftKey?-1:1)+ordered.length)%ordered.length]
  lastNavalCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`海軍巡覽 ${ordered.indexOf(next)+1}／${ordered.length}：${UNIT_NAMES[next.type]}耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%），${navalStatus(next)}${ratio<=0.3?'，快沉了，右鍵撤退回港':ratio<=0.5?'，受損嚴重，考慮撤退':''}；, 下一艘、Shift+, 上一艘`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('海軍巡覽')){
  pauseHelp.textContent+='海軍巡覽：按 , 依受損程度逐一跳到己方作戰艦艇（Shift+, 往回，航母會提示艦載機待命／出擊／整補），Alt+, 看海軍總覽（各艦種數量與最弱一艘）；按 / 一次選取全部作戰艦艇，Shift+/ 選取耐久不超過一半者。'
}

// 第 39 輪：能源巡覽與能源總覽（不新增按鈕）
// 風力發電站與核電廠會持續生產能源（每座每秒 0.4／1.2），
// 但哪座受損、合計每秒產多少、核電廠快被打爆了（被摧毀會
// 引發核爆）原本只能逐一點擊才知道，經濟總覽（U）也只看採集
// 人數。字母鍵與常用符號已用滿，改用數字 9 與反斜線：按 9
// 依耐久比例由低到高逐一跳到己方完工的發電建築（Shift+9 往
// 回），提示每秒產能源與耐久，核電廠受損明說核爆風險；
// Alt+9 看能源總覽（各類座數、合計產量、能源存量、受損幾座
// 與最弱一座）；按 \ 一次選取全部發電建築，Shift+\ 一次選取
// 耐久不超過一半者。名單每次按鍵重新計算，被摧毀自動校正，
// 新戰局巡覽位置自動重置。全部是本機選取與鏡頭狀態，不下
// 命令、不影響平衡與同步格式；暫停、重播、輸入框與對話框中
// 不觸發。
const POWER_OUTPUT:Partial<Record<BuildingType,number>>={windfarm:0.4,'nuclear-plant':1.2}
let powerCycleGame:unknown=null,lastPowerCycleId=0
function ownPowerPlants(){
  if(!game)return[]
  return game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&POWER_OUTPUT[building.type]!==undefined)
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Digit9'&&event.code!=='Backslash')return
  if(event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==powerCycleGame){powerCycleGame=game;lastPowerCycleId=0}
  const plants=ownPowerPlants()
  if(!plants.length){toast('目前沒有己方完工的發電建築：研發「再生能源」後可建造風力發電站，研發「核工程」後可建造核電廠，每座都會持續生產能源');return}
  if(event.code==='Backslash'){
    if(event.altKey)return
    if(event.shiftKey){
      const critical=plants.filter(building=>building.hp/building.maxHp<=0.5)
      if(!critical.length){toast(`發電建築沒有耐久不超過一半者（共 ${plants.length} 座）；按 9 逐一檢查，Alt+9 看能源總覽`);return}
      game.selected=new Set(critical.map(building=>building.id))
      const weakest=[...critical].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
      renderer.center(weakest.x,weakest.y)
      toast(`已選取 ${critical.length} 座耐久不超過一半的發電建築，鏡頭移到最弱的${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）${weakest.type==='nuclear-plant'?'：核電廠被打爆會引發核爆，派部隊守衛並把附近部隊拉遠':''}`)
    }else{
      game.selected=new Set(plants.map(building=>building.id))
      const damaged=plants.filter(building=>building.hp<building.maxHp).length
      toast(`已選取全部 ${plants.length} 座發電建築${damaged?`，其中 ${damaged} 座受損（按 9 逐一檢查）`:'，全部完好'}`)
    }
    updateHud()
    return
  }
  if(event.altKey){
    const windfarms=plants.filter(building=>building.type==='windfarm').length
    const nuclearPlants=plants.filter(building=>building.type==='nuclear-plant').length
    const output=plants.reduce((sum,building)=>sum+(POWER_OUTPUT[building.type]??0),0)
    const damaged=plants.filter(building=>building.hp<building.maxHp)
    const weakest=[...plants].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    toast(`能源總覽：風力發電站 ${windfarms} 座、核電廠 ${nuclearPlants} 座，合計每秒生產 ${output.toFixed(1)} 能源，目前存量 ${Math.floor(game.wallets[playerTeam].fuel)}，受損 ${damaged.length} 座${damaged.length?`，最弱的是${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）${weakest.type==='nuclear-plant'?'，核電廠被打爆會引發核爆':''}`:'，全部完好'}。按 9 逐一檢查發電建築，\\ 全選`)
    updateHud()
    return
  }
  const ordered=[...plants].sort((a,b)=>(a.hp/a.maxHp)-(b.hp/b.maxHp)||a.id-b.id)
  const current=ordered.findIndex(building=>building.id===lastPowerCycleId)
  const next=ordered[(current+(event.shiftKey?-1:1)+ordered.length)%ordered.length]
  lastPowerCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`能源巡覽 ${ordered.indexOf(next)+1}／${ordered.length}：${BUILDING_NAMES[next.type]}每秒生產 ${POWER_OUTPUT[next.type]} 能源，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${next.type==='nuclear-plant'&&ratio<=0.5?'，核電廠被打爆會引發核爆，派部隊守衛並把附近部隊拉遠':ratio<=0.5?'，受損嚴重，派部隊守衛':''}；9 下一座、Shift+9 上一座`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('能源巡覽')){
  pauseHelp.textContent+='能源巡覽：按 9 依耐久由低到高逐一跳到己方發電建築（Shift+9 往回，核電廠受損會提醒核爆風險），Alt+9 看能源總覽（座數、合計產量與存量）；按 \\ 一次選取全部發電建築，Shift+\\ 選取耐久不超過一半者。'
}

// 第 40 輪：據點巡覽與據點總覽（不新增按鈕）
// 主城與前哨是拓荒者存放資源的地方，也是建造領土的中心
// （主城周圍 420、前哨周圍 320 內才能建造），主城全倒更會
// 直接戰敗；但 Home 只跳回主城，前哨哪座受損、哪座島的
// 拓荒者還沒有據點可存放資源，原本只能逐一點擊或選取
// 拓荒者才看得到。字母鍵與常用符號已用滿，[／] 只在重播時
// 調速度，戰鬥中借用：按 [ 依耐久比例由低到高逐一跳到己方
// 完工的主城與前哨（Shift+[ 往回），提示耐久與領土內建築
// 數，主城受損明說戰敗風險；Alt+[ 看據點總覽（主城與前哨
// 座數、受損幾座、群島已設據點的島數、所在島沒有據點的
// 拓荒者人數）；按 ] 一次選取全部據點，Shift+] 一次選取
// 耐久不超過一半者。名單每次按鍵重新計算，被摧毀自動校正，
// 新戰局巡覽位置自動重置。全部是本機選取與鏡頭狀態，不下
// 命令、不影響平衡與同步格式；暫停、重播、輸入框與對話框中
// 不觸發。
let baseCycleGame:unknown=null,lastBaseCycleId=0
function ownBases(){
  if(!game)return[]
  return game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&(building.type==='hq'||building.type==='outpost'))
}
function baseTerritoryBuildings(base:BuildingState){
  const radius=base.type==='hq'?420:320
  return game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&building.id!==base.id&&Math.hypot(building.x-base.x,building.y-base.y)<radius).length
}
function strandedWorkers(bases:BuildingState[]){
  if(!game||game.mapId!=='isles')return 0
  const covered=new Set(bases.map(base=>landRegionAt(game!.mapId,base.x,base.y)))
  return game.units.filter(unit=>{
    if(unit.team!==playerTeam||unit.type!=='worker'||unit.hp<=0||unit.embarkedOn!==null||unit.shelteredIn!==undefined)return false
    if(!(unit.carrying>0||unit.harvestId!==null))return false
    const region=landRegionAt(game!.mapId,unit.x,unit.y)
    return region>=0&&!covered.has(region)
  }).length
}
window.addEventListener('keydown',event=>{
  if(event.code!=='BracketLeft'&&event.code!=='BracketRight')return
  if(event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==baseCycleGame){baseCycleGame=game;lastBaseCycleId=0}
  const bases=ownBases()
  if(!bases.length){toast('目前沒有己方完工的主城或前哨：選拓荒者在建造分頁建造前哨，拓荒者採集後才能就近存放資源');return}
  if(event.code==='BracketRight'){
    if(event.altKey)return
    if(event.shiftKey){
      const critical=bases.filter(building=>building.hp/building.maxHp<=0.5)
      if(!critical.length){toast(`據點沒有耐久不超過一半者（共 ${bases.length} 座）；按 [ 逐一檢查，Alt+[ 看據點總覽`);return}
      game.selected=new Set(critical.map(building=>building.id))
      const weakest=[...critical].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
      renderer.center(weakest.x,weakest.y)
      toast(`已選取 ${critical.length} 座耐久不超過一半的據點，鏡頭移到最弱的${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）${weakest.type==='hq'?'：主城全倒就會戰敗，派部隊守衛':''}`)
    }else{
      game.selected=new Set(bases.map(building=>building.id))
      const damaged=bases.filter(building=>building.hp<building.maxHp).length
      toast(`已選取全部 ${bases.length} 座據點（主城 ${bases.filter(building=>building.type==='hq').length} 座、前哨 ${bases.filter(building=>building.type==='outpost').length} 座）${damaged?`，其中 ${damaged} 座受損（按 [ 逐一檢查）`:'，全部完好'}`)
    }
    updateHud()
    return
  }
  if(event.altKey){
    const headquarters=bases.filter(building=>building.type==='hq').length
    const outposts=bases.filter(building=>building.type==='outpost').length
    const unfinished=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress<1&&building.type==='outpost').length
    const damaged=bases.filter(building=>building.hp<building.maxHp)
    const weakest=[...bases].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    const islands=MAPS[game.mapId].islands.length
    const coveredIslands=islands?new Set(bases.map(base=>landRegionAt(game!.mapId,base.x,base.y)).filter(region=>region>=0)).size:0
    const stranded=strandedWorkers(bases)
    toast(`據點總覽：主城 ${headquarters} 座、前哨 ${outposts} 座${unfinished?`（另有 ${unfinished} 座前哨施工中）`:''}，受損 ${damaged.length} 座${damaged.length?`，最弱的是${BUILDING_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）${weakest.type==='hq'?'，主城全倒就會戰敗':''}`:'，全部完好'}${islands?`；群島共 ${islands} 座島，已有據點 ${coveredIslands} 座${stranded?`，有 ${stranded} 名拓荒者所在島沒有據點、採集後無法存放資源，請在該島建造前哨`:''}`:''}。按 [ 逐一檢查據點，] 全選`)
    updateHud()
    return
  }
  const ordered=[...bases].sort((a,b)=>(a.hp/a.maxHp)-(b.hp/b.maxHp)||a.id-b.id)
  const current=ordered.findIndex(building=>building.id===lastBaseCycleId)
  const next=ordered[(current+(event.shiftKey?-1:1)+ordered.length)%ordered.length]
  lastBaseCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`據點巡覽 ${ordered.indexOf(next)+1}／${ordered.length}：${BUILDING_NAMES[next.type]}耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%），領土內有 ${baseTerritoryBuildings(next)} 座己方建築${next.type==='hq'&&ratio<=0.5?'，主城全倒就會戰敗，派部隊守衛':ratio<=0.5?'，受損嚴重，被摧毀後附近拓荒者將無處存放資源，派部隊守衛':''}；[ 下一座、Shift+[ 上一座`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('據點巡覽')){
  pauseHelp.textContent+='據點巡覽：按 [ 依耐久由低到高逐一跳到己方主城與前哨（Shift+[ 往回，主城受損會提醒戰敗風險），Alt+[ 看據點總覽（座數、受損、群島已設據點的島數與無據點可存放資源的拓荒者人數）；按 ] 一次選取全部據點，Shift+] 選取耐久不超過一半者。'
}

// 第 41 輪：治療巡覽與治療總覽（不新增按鈕）
// 教堂會在傷兵進入 230 範圍內時派出神父治療陸上單位，但哪
// 些傷兵在治療範圍外、離最近的教堂多遠、神父正在治誰，原本
// 只能逐一點擊才知道；受損巡覽（T）混在全部單位與建築裡，
// 分不出誰有被教堂覆蓋。字母與常用符號已用滿，. 是閒置拓荒
// 者、/ 是全選作戰艦艇，兩者都不用 Alt，借用 Alt 組合：按
// Alt+. 依耐久比例由低到高逐一跳到治療範圍外的己方陸上傷兵
// （Shift+Alt+. 往回），選取並移動鏡頭，提示耐久與離最近教堂
// 的距離（沒有教堂明說建造方法）；Alt+/ 看治療總覽（教堂座
// 數、傷兵總數、範圍內外各幾名、神父正在治療幾名與最弱的
// 未覆蓋傷兵）；Alt+Shift+/ 一次選取全部治療範圍外的傷兵，
// 方便右鍵撤回教堂旁。名單每次按鍵重新計算，傷兵陣亡、痊癒
// 或進入範圍自動校正，新戰局巡覽位置自動重置。全部是本機選
// 取與鏡頭狀態，不下命令、不影響平衡與同步格式；暫停、重
// 播、輸入框與對話框中不觸發。
let healCycleGame:unknown=null,lastHealCycleId=0
function ownChurches(){
  if(!game)return[]
  return game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.progress>=1&&building.type==='church')
}
function ownWoundedLand(){
  if(!game)return[]
  return game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.hp<unit.maxHp-1&&unit.type!=='priest'&&!unit.healer&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&UNIT[unit.type].domain==='land')
}
function nearestChurchDistance(unit:UnitState,churches:BuildingState[]){
  if(!churches.length)return null
  return Math.min(...churches.map(church=>Math.hypot(unit.x-church.x,unit.y-church.y)))
}
window.addEventListener('keydown',event=>{
  if(!event.altKey||(event.code!=='Period'&&event.code!=='Slash'))return
  if(event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==healCycleGame){healCycleGame=game;lastHealCycleId=0}
  const churches=ownChurches()
  const wounded=ownWoundedLand()
  const uncovered=wounded.filter(unit=>{const distance=nearestChurchDistance(unit,churches);return distance===null||distance>230})
  if(event.code==='Slash'&&event.shiftKey){
    if(!uncovered.length){toast(wounded.length?`傷兵 ${wounded.length} 名全部在教堂治療範圍內，神父會依序治療；Alt+/ 看治療總覽`:'目前沒有己方陸上傷兵；Alt+/ 看治療總覽');return}
    game.selected=new Set(uncovered.map(unit=>unit.id))
    const weakest=[...uncovered].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    renderer.center(weakest.x,weakest.y)
    toast(`已選取 ${uncovered.length} 名治療範圍外的傷兵，鏡頭移到最弱的${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）：${churches.length?'右鍵點教堂旁撤回治療範圍內':'先選拓荒者建造教堂，傷兵靠近後神父會自動治療'}`)
    updateHud()
    return
  }
  if(event.code==='Slash'){
    const priests=game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&(unit.type==='priest'||unit.healer)&&unit.healingTargetId!==undefined)
    const weakest=uncovered.length?[...uncovered].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]:null
    toast(`治療總覽：教堂 ${churches.length} 座，陸上傷兵 ${wounded.length} 名（治療範圍內 ${wounded.length-uncovered.length} 名、範圍外 ${uncovered.length} 名），神父正在治療 ${priests.length} 名${weakest?`，範圍外最弱的是${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）`:''}${!churches.length&&wounded.length?'；還沒有教堂，選拓荒者建造教堂後，傷兵靠近神父會自動治療':''}。按 Alt+. 逐一檢查範圍外傷兵，Alt+Shift+/ 全選`)
    updateHud()
    return
  }
  if(!uncovered.length){toast(wounded.length?`傷兵 ${wounded.length} 名全部在教堂治療範圍內，神父會依序治療；Alt+/ 看治療總覽`:'目前沒有己方陸上傷兵；Alt+/ 看治療總覽');return}
  const ordered=[...uncovered].sort((a,b)=>(a.hp/a.maxHp)-(b.hp/b.maxHp)||a.id-b.id)
  const current=ordered.findIndex(unit=>unit.id===lastHealCycleId)
  const next=ordered[(current+(event.shiftKey?-1:1)+ordered.length)%ordered.length]
  lastHealCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  const distance=nearestChurchDistance(next,churches)
  toast(`治療巡覽 ${ordered.indexOf(next)+1}／${ordered.length}：${UNIT_NAMES[next.type]}耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%），在教堂治療範圍外${distance===null?'，目前還沒有教堂，選拓荒者建造教堂後把傷兵撤到教堂旁':`，離最近的教堂約 ${Math.round(distance)}，撤回 230 範圍內神父就會治療`}${ratio<=0.3?'；耐久不超過三成，先撤退保命':''}；Alt+. 下一名、Shift+Alt+. 上一名`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('治療巡覽')){
  pauseHelp.textContent+='治療巡覽：按 Alt+. 依耐久由低到高逐一跳到教堂治療範圍外的陸上傷兵（Shift+Alt+. 往回，提示離最近教堂的距離），Alt+/ 看治療總覽（教堂座數、範圍內外傷兵與神父治療中人數）；按 Alt+Shift+/ 一次選取全部治療範圍外的傷兵，方便撤回教堂旁。'
}

// 第 42 輪：廢墟回收巡覽與回收總覽（不新增按鈕）
// 建築被摧毀後會留下廢墟材料（木材／石材／金屬／能源，
// 回收比例 25%，研發「資源回收」後 40%），戰況訊息只在當下
// 提醒一次；之後哪裡還有多少材料沒取回、哪處廢墟沒人去撿、
// 哪處落在永久核災焦土裡根本撿不到，原本無處查看，採集巡覽
// （Y）也只看正在採集的資源點。字母與常用符號已用滿，0／-／=
// 是鏡頭縮放且不用 Alt，借用 Alt 組合：按 Alt+0 依剩餘材料
// 總量由多到少逐一跳到廢墟（Shift+Alt+0 往回），鏡頭移到廢墟，
// 提示原建築、各資源剩餘量、幾名拓荒者正在取回；沒人取回時
// 自動選取最近的閒置拓荒者，右鍵點廢墟即可派去；落在焦土內
// 的明說撿不到。Alt+- 看回收總覽（廢墟處數、各資源剩餘總量、
// 正在取回人數、焦土內撿不到的量、是否已研發資源回收）；
// Alt+= 一次選取全部閒置拓荒者並把鏡頭移到材料最多的可撿
// 廢墟，方便一次派去。名單每次按鍵重新計算，材料取完自動
// 校正，新戰局巡覽位置自動重置。全部是本機選取與鏡頭狀態，
// 不下命令、不影響平衡與同步格式；暫停、重播、輸入框與對話
// 框中不觸發。
function ruinIdleWorkers():UnitState[]{
  if(!game)return[]
  return game.units.filter(u=>u.team===playerTeam&&u.type==='worker'&&u.hp>0&&!u.healer
    &&u.embarkedOn===null&&u.boardTargetId===null&&u.target===null&&u.targetId===null
    &&u.harvestId===null&&u.buildingId===undefined&&u.shelteredIn===undefined
    &&u.healingTargetId===undefined&&u.repairBuildingId===undefined&&!u.demolishTarget
    &&!u.patrol&&!u.guardPoint&&u.carrying<=0).sort((a,b)=>a.id-b.id)
}
let ruinCycleGame:unknown=null,lastRuinCycleId=0
type RuinGroup={ruinId:number;buildingType?:BuildingType;x:number;y:number;amounts:Partial<Record<Resource,number>>;total:number;workers:number;inFallout:boolean}
function ruinGroups():RuinGroup[]{
  if(!game)return[]
  const groups=new Map<number,RuinGroup>()
  for(const node of game.nodes){
    if(node.ruinId===undefined||node.amount<=0)continue
    let group=groups.get(node.ruinId)
    if(!group){group={ruinId:node.ruinId,buildingType:node.ruinBuildingType,x:node.x,y:node.y,amounts:{},total:0,workers:0,inFallout:false};groups.set(node.ruinId,group)}
    group.amounts[node.type]=(group.amounts[node.type]??0)+node.amount
    group.total+=node.amount
    if(game.isInFallout(node))group.inFallout=true
  }
  const nodeRuin=new Map(game.nodes.filter(node=>node.ruinId!==undefined).map(node=>[node.id,node.ruinId!]))
  for(const unit of game.units){
    if(unit.team!==playerTeam||unit.type!=='worker'||unit.hp<=0||unit.harvestId===null)continue
    const ruinId=nodeRuin.get(unit.harvestId)
    if(ruinId!==undefined){const group=groups.get(ruinId);if(group)group.workers++}
  }
  return [...groups.values()].sort((a,b)=>b.total-a.total||a.ruinId-b.ruinId)
}
function ruinAmountsText(amounts:Partial<Record<Resource,number>>){
  return (Object.entries(amounts) as Array<[Resource,number]>).filter(([,amount])=>amount>0).map(([resource,amount])=>`${RESOURCE_NAMES[resource]} ${Math.floor(amount)}`).join('、')
}
window.addEventListener('keydown',event=>{
  if(!event.altKey||(event.code!=='Digit0'&&event.code!=='Minus'&&event.code!=='Equal'))return
  if(event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==ruinCycleGame){ruinCycleGame=game;lastRuinCycleId=0}
  const ruins=ruinGroups()
  if(event.code==='Minus'){
    if(!ruins.length){toast('回收總覽：目前沒有廢墟材料可取回；建築被摧毀後會留下廢墟，派拓荒者右鍵點廢墟即可取回剩餘材料');return}
    const reachable=ruins.filter(ruin=>!ruin.inFallout)
    const totals:Partial<Record<Resource,number>>={}
    for(const ruin of reachable)for(const [resource,amount] of Object.entries(ruin.amounts) as Array<[Resource,number]>)totals[resource]=(totals[resource]??0)+amount
    const trapped=ruins.filter(ruin=>ruin.inFallout).reduce((sum,ruin)=>sum+ruin.total,0)
    const workers=ruins.reduce((sum,ruin)=>sum+ruin.workers,0)
    toast(`回收總覽：廢墟 ${ruins.length} 處，可取回 ${ruinAmountsText(totals)||'無'}，${workers} 名拓荒者正在取回${trapped?`；另有約 ${Math.floor(trapped)} 單位材料落在永久核災焦土內，撿不到`:''}${game.hasTech(playerTeam,'recycling')?'；已研發「資源回收」，之後廢墟可取回比例提高到 40%':'；研發「資源回收」後，廢墟可取回比例由 25% 提高到 40%'}。按 Alt+0 逐一查看廢墟，Alt+= 選取全部閒置拓荒者`)
    updateHud()
    return
  }
  if(event.code==='Equal'){
    const reachable=ruins.filter(ruin=>!ruin.inFallout)
    if(!reachable.length){toast(ruins.length?'廢墟材料全部落在永久核災焦土內，撿不到；Alt+- 看回收總覽':'目前沒有廢墟材料可取回；Alt+- 看回收總覽');return}
    const idle=ruinIdleWorkers()
    if(!idle.length){toast(`目前沒有閒置拓荒者可派去取回廢墟材料（共 ${reachable.length} 處可撿）；等採集中的拓荒者空下來再派`);return}
    game.selected=new Set(idle.map(unit=>unit.id))
    renderer.center(reachable[0].x,reachable[0].y)
    toast(`已選取全部 ${idle.length} 名閒置拓荒者，鏡頭移到材料最多的${reachable[0].buildingType?BUILDING_NAMES[reachable[0].buildingType]:'建築'}廢墟（${ruinAmountsText(reachable[0].amounts)}）：右鍵點廢墟派他們取回材料`)
    updateHud()
    return
  }
  if(!ruins.length){toast('目前沒有廢墟材料可取回；建築被摧毀後會留下廢墟，派拓荒者右鍵點廢墟即可取回剩餘材料，Alt+- 看回收總覽');return}
  const current=ruins.findIndex(ruin=>ruin.ruinId===lastRuinCycleId)
  const next=ruins[(current+(event.shiftKey?-1:1)+ruins.length)%ruins.length]
  lastRuinCycleId=next.ruinId
  renderer.center(next.x,next.y)
  let dispatch=''
  if(next.inFallout)dispatch='；這處廢墟在永久核災焦土內，拓荒者進不去，材料撿不到'
  else if(next.workers>0)dispatch=`；${next.workers} 名拓荒者正在取回`
  else{
    const idle=ruinIdleWorkers().sort((a,b)=>Math.hypot(a.x-next.x,a.y-next.y)-Math.hypot(b.x-next.x,b.y-next.y)||a.id-b.id)[0]
    if(idle){game.selected=new Set([idle.id]);dispatch='；還沒人去撿，已選取最近的閒置拓荒者，右鍵點廢墟派他取回'}
    else dispatch='；還沒人去撿，目前也沒有閒置拓荒者'
  }
  toast(`廢墟巡覽 ${ruins.indexOf(next)+1}／${ruins.length}：${next.buildingType?BUILDING_NAMES[next.buildingType]:'建築'}廢墟剩 ${ruinAmountsText(next.amounts)}${dispatch}；Alt+0 下一處、Shift+Alt+0 上一處`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('廢墟巡覽')){
  pauseHelp.textContent+='廢墟巡覽：按 Alt+0 依剩餘材料由多到少逐一跳到建築廢墟（Shift+Alt+0 往回，沒人取回時自動選取最近的閒置拓荒者，右鍵點廢墟派他取回；焦土內的廢墟會明說撿不到），Alt+- 看回收總覽（廢墟處數、各資源剩餘總量與正在取回人數）；按 Alt+= 一次選取全部閒置拓荒者並跳到材料最多的廢墟。'
}

// 第 43 輪：科技巡覽與科技總覽（不新增按鈕）
// 研究分頁的科技卡要逐張看才知道哪項現在研發得起、哪項卡在
// 時代／設施／資源，生產與研究進度（I）也只看進行中的研究。
// 數字鍵 1～4 是編隊、5～8 是鏡頭書籤且都不用 Alt，借用
// Alt+1～3：按 Alt+1 依「現在可研發優先、再依所需時代」逐一
// 巡覽尚未研發的科技（Shift+Alt+1 往回），提示效果、費用、
// 研究設施與卡住原因，研究設施存在時選取它並移動鏡頭；
// Alt+2 看科技總覽（已研發幾項、研發中進度、現在可研發幾項
// 與名稱、卡住幾項）；Alt+3 直接跳到研發中或第一項可研發科技
// 的研究設施並切到既有的研究分頁。名單每次按鍵重新計算，
// 研發完成自動校正，新戰局巡覽位置自動重置。全部是本機選取、
// 鏡頭與分頁狀態，不下命令、不影響平衡與同步格式；暫停、
// 重播、輸入框與對話框中不觸發。
let techCycleGame:unknown=null,lastTechCycleId=''
function ownTechEntries(){
  if(!game)return[]
  const pending=game.researchQueue[playerTeam]
  return (Object.entries(TECHNOLOGIES) as Array<[TechId,typeof TECHNOLOGIES[TechId]]>)
    .map(([tech,spec],index)=>({tech,spec,index,reason:game!.researchFailureReason(tech,playerTeam)}))
    .filter(entry=>(!entry.spec.faction||entry.spec.faction===game!.factions[playerTeam])&&!game!.hasTech(playerTeam,entry.tech)&&pending?.tech!==entry.tech)
    .sort((a,b)=>(a.reason?1:0)-(b.reason?1:0)||a.spec.era-b.spec.era||a.index-b.index)
}
function techFacility(tech:TechId){
  if(!game)return undefined
  const type=TECHNOLOGIES[tech].building
  const sites=game.buildings.filter(building=>building.team===playerTeam&&building.type===type&&building.hp>0)
  return sites.find(building=>building.progress>=1)??sites[0]
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Digit1'&&event.code!=='Digit2'&&event.code!=='Digit3')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==techCycleGame){techCycleGame=game;lastTechCycleId=''}
  const entries=ownTechEntries()
  const pending=game.researchQueue[playerTeam]
  const total=(Object.values(TECHNOLOGIES)).filter(spec=>!spec.faction||spec.faction===game!.factions[playerTeam]).length
  const done=total-entries.length-(pending?1:0)
  if(event.code==='Digit2'){
    const ready=entries.filter(entry=>!entry.reason)
    const site=pending?techFacility(pending.tech):undefined
    toast(`科技總覽：已研發 ${done}／${total} 項${pending?`，正在研發「${TECHNOLOGIES[pending.tech].name}」剩 ${Math.ceil(pending.remaining)} 秒${site&&site.progress>=1?'':`，但${BUILDING_NAMES[TECHNOLOGIES[pending.tech].building]}不在了，研究已暫停，重建後繼續`}`:'，目前沒有進行中的研究'}；${ready.length?`現在可研發 ${ready.length} 項（${ready.map(entry=>entry.spec.name).join('、')}）`:'現在沒有可直接研發的科技'}，卡住 ${entries.length-ready.length} 項。按 Alt+1 逐一查看，Alt+3 跳到研究設施`)
    updateHud()
    return
  }
  if(event.code==='Digit3'){
    const focusTech=pending?.tech??entries.find(entry=>!entry.reason)?.tech??entries[0]?.tech
    if(!focusTech){toast(`科技已全部研發完成（共 ${total} 項），不用再研究了`);return}
    const site=techFacility(focusTech)
    document.querySelector<HTMLButtonElement>('[data-tab="research"]')?.click()
    if(site){game.selected=new Set([site.id]);renderer.center(site.x,site.y)}
    toast(pending?`正在研發「${TECHNOLOGIES[focusTech].name}」剩 ${Math.ceil(pending.remaining)} 秒，已切到研究分頁${site?`並跳到${BUILDING_NAMES[site.type]}`:`，但${BUILDING_NAMES[TECHNOLOGIES[focusTech].building]}不在了，研究已暫停，重建後繼續`}`:entries.find(entry=>!entry.reason)?`「${TECHNOLOGIES[focusTech].name}」現在可研發（${TECHNOLOGIES[focusTech].description}，費用 ${costText(TECHNOLOGIES[focusTech].cost)}），已切到研究分頁${site?`並跳到${BUILDING_NAMES[site.type]}，點科技卡即可開始`:'，點科技卡即可開始'}`:`目前沒有可直接研發的科技，最接近的是「${TECHNOLOGIES[focusTech].name}」：${entries[0].reason}已切到研究分頁，按 Alt+1 逐一查看卡住原因`)
    updateHud()
    return
  }
  if(!entries.length){
    toast(pending?`只剩「${TECHNOLOGIES[pending.tech].name}」研發中（剩 ${Math.ceil(pending.remaining)} 秒），其他科技都已研發完成；Alt+2 看科技總覽`:`科技已全部研發完成（共 ${total} 項）；Alt+2 看科技總覽`)
    return
  }
  const current=entries.findIndex(entry=>entry.tech===lastTechCycleId)
  const next=entries[(current+(event.shiftKey?-1:1)+entries.length)%entries.length]
  lastTechCycleId=next.tech
  const site=techFacility(next.tech)
  if(site){game.selected=new Set([site.id]);renderer.center(site.x,site.y)}
  toast(`科技巡覽 ${entries.indexOf(next)+1}／${entries.length}：「${next.spec.name}」${next.spec.description}，費用 ${costText(next.spec.cost)}，在${BUILDING_NAMES[next.spec.building]}研究；${next.reason?`目前卡住：${next.reason}`:'現在可研發，Alt+3 跳到研究設施並切到研究分頁'}${site&&site.progress<1?`（${BUILDING_NAMES[site.type]}還在施工）`:''}；Alt+1 下一項、Shift+Alt+1 上一項`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('科技巡覽')){
  pauseHelp.textContent+='科技巡覽：按 Alt+1 依現在可研發優先逐一查看尚未研發的科技（Shift+Alt+1 往回，提示效果、費用與卡住原因，研究設施存在時會選取並跳過去），Alt+2 看科技總覽（已研發、研發中、可研發與卡住各幾項）；按 Alt+3 跳到研發中或第一項可研發科技的研究設施並切到研究分頁。'
}

// 第 44 輪：敵情巡覽與敵情總覽（不新增按鈕）
// 看得到的敵軍散在戰場各處，哪一支離主城最近、最危險只能靠
// 小地圖紅點猜，警報巡覽（空白鍵）也只記被攻擊的位置。數字鍵
// 1～3 的 Alt 已用於科技巡覽，借用 Alt+4～6：按 Alt+4 依
// 「離己方主城由近到遠」逐一跳到目前看得到的敵方作戰單位
// （Shift+Alt+4 往回），只移動鏡頭不選取敵人，提示兵種、
// 所屬隊伍、耐久與距主城距離；Alt+5 看敵情總覽（看得到的
// 敵方作戰單位依陸海空各幾名、敵方拓荒者與建築各幾座、
// 最近的威脅）；Alt+6 直接跳到離主城最近的敵方作戰單位。
// 只列 isVisible 看得到的敵人，不洩漏迷霧後的情報；名單每次
// 按鍵重新計算，敵人離開視野或陣亡自動校正，新戰局巡覽位置
// 自動重置。全部是本機鏡頭狀態，不下命令、不影響平衡與同步
// 格式；暫停、重播、輸入框與對話框中不觸發。
let enemyCycleGame:unknown=null,lastEnemyCycleId=0
function ownHq(){
  return game?.buildings.find(building=>building.team===playerTeam&&building.type==='hq'&&building.hp>0)
}
function visibleEnemies(){
  if(!game)return[]
  const hq=ownHq()
  return game.units
    .filter(unit=>unit.hp>0&&unit.embarkedOn===null&&unit.type!=='worker'&&unit.type!=='priest'&&!game!.isAlly(playerTeam,unit.team)&&game!.isVisible(playerTeam,unit))
    .map(unit=>({unit,distance:hq?Math.hypot(unit.x-hq.x,unit.y-hq.y):0}))
    .sort((a,b)=>a.distance-b.distance||a.unit.id-b.unit.id)
}
function enemyTeamName(team:Team){
  return game?.playerNames[team]??`隊伍 ${team+1}`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Digit4'&&event.code!=='Digit5'&&event.code!=='Digit6')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==enemyCycleGame){enemyCycleGame=game;lastEnemyCycleId=0}
  const enemies=visibleEnemies()
  const hq=ownHq()
  if(event.code==='Digit5'){
    const byDomain={land:0,sea:0,air:0}
    for(const {unit} of enemies)byDomain[UNIT[unit.type].domain]++
    const workers=game.units.filter(unit=>unit.hp>0&&unit.type==='worker'&&!game!.isAlly(playerTeam,unit.team)&&game!.isVisible(playerTeam,unit)).length
    const buildings=game.buildings.filter(building=>building.hp>0&&!game!.isAlly(playerTeam,building.team)&&game!.isVisible(playerTeam,building)).length
    const nearest=enemies[0]
    toast(enemies.length||workers||buildings?`敵情總覽：目前看得到敵方作戰單位 ${enemies.length} 名（陸軍 ${byDomain.land}、海軍 ${byDomain.sea}、空軍 ${byDomain.air}）、敵方拓荒者 ${workers} 名、敵方建築 ${buildings} 座${nearest?`；離主城最近的是${enemyTeamName(nearest.unit.team)}的${UNIT_NAMES[nearest.unit.type]}，距主城約 ${Math.round(nearest.distance)}`:'；沒有看得到的敵方作戰單位'}。按 Alt+4 逐一查看，Alt+6 跳到最近的威脅`:'敵情總覽：目前看不到任何敵方單位或建築；派部隊往外偵查，或等警報出現再按空白鍵跳過去')
    updateHud()
    return
  }
  if(!enemies.length){toast('目前看不到敵方作戰單位；Alt+5 看敵情總覽，派部隊往外偵查擴大視野');return}
  if(event.code==='Digit6'){
    const nearest=enemies[0]
    lastEnemyCycleId=nearest.unit.id
    renderer.center(nearest.unit.x,nearest.unit.y)
    toast(`最近的威脅：${enemyTeamName(nearest.unit.team)}的${UNIT_NAMES[nearest.unit.type]}，耐久 ${Math.ceil(nearest.unit.hp)}${hq?`，距主城約 ${Math.round(nearest.distance)}${nearest.distance<600?'，已經很接近主城了，派部隊攔截':''}`:''}；Alt+4 逐一查看其他敵軍`)
    updateHud()
    return
  }
  const current=enemies.findIndex(entry=>entry.unit.id===lastEnemyCycleId)
  const next=enemies[(current+(event.shiftKey?-1:1)+enemies.length)%enemies.length]
  lastEnemyCycleId=next.unit.id
  renderer.center(next.unit.x,next.unit.y)
  toast(`敵情巡覽 ${enemies.indexOf(next)+1}／${enemies.length}：${enemyTeamName(next.unit.team)}的${UNIT_NAMES[next.unit.type]}，耐久 ${Math.ceil(next.unit.hp)}${hq?`，距主城約 ${Math.round(next.distance)}${next.distance<600?'，已經很接近主城了':''}`:''}；Alt+4 下一名、Shift+Alt+4 上一名`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('敵情巡覽')){
  pauseHelp.textContent+='敵情巡覽：按 Alt+4 依離主城由近到遠逐一跳到看得到的敵方作戰單位（Shift+Alt+4 往回，只移動鏡頭），Alt+5 看敵情總覽（看得到的敵方陸海空、拓荒者與建築各多少、最近的威脅）；按 Alt+6 直接跳到離主城最近的敵方作戰單位。'
}

// 第 45 輪：核武巡覽與核武總覽（不新增按鈕）
// B-2 哪架已裝彈、哪架補彈還剩幾秒、核彈庫存與製造進度，
// 原本要逐一選取 B-2 或看上方小字才知道，空軍巡覽（X）也
// 只分停機／整補／返航。Alt+1～6 已用於科技與敵情巡覽，
// 借用 Alt+7／8：按 Alt+7 依就緒程度逐一跳到己方 B-2
// （Shift+Alt+7 往回），選取並移動鏡頭，提示裝彈狀態、
// 耐久與補彈剩餘秒數；Alt+8 看核武總覽（庫存、已裝彈、
// 補彈中、製造中與已知焦土各多少）；Shift+Alt+8 一次選取
// 全部已裝彈的 B-2。焦土只算自己已知的位置（看得到、己方
// 或盟友造成、或已收到情報），不洩漏迷霧後的情報；名單
// 每次按鍵重新計算，被擊落自動校正，新戰局巡覽位置自動
// 重置。全部是本機選取與鏡頭狀態，不下命令、不影響平衡
// 與同步格式；暫停、重播、輸入框與對話框中不觸發。
let nuclearCycleGame:unknown=null,lastNuclearCycleId=0
function ownBombers(){
  if(!game)return[]
  const rank=(unit:UnitState)=>unit.nuclearCountdown!==undefined?0:unit.nuclearBombLoaded&&!unit.airParked?1:unit.nuclearBombLoaded?2:unit.nuclearReloadRemaining!==undefined?3:4
  return game.units
    .filter(unit=>unit.team===playerTeam&&unit.type==='b2'&&unit.hp>0)
    .sort((a,b)=>rank(a)-rank(b)||(a.nuclearReloadRemaining??0)-(b.nuclearReloadRemaining??0)||a.id-b.id)
}
function bomberStatus(unit:UnitState){
  if(!game)return''
  if(unit.nuclearCountdown!==undefined)return`投彈倒數 ${Math.ceil(unit.nuclearCountdown)} 秒`
  if(unit.nuclearBombLoaded&&unit.airParked)return'已裝彈，停在機場旁（先按「B-2 起飛」）'
  if(unit.nuclearBombLoaded)return'已裝彈飛行中（按「核打擊」指定爆心）'
  if(unit.nuclearReloadRemaining!==undefined)return`補彈中，剩 ${Math.ceil(unit.nuclearReloadRemaining)} 秒`
  if((game.nuclearWarheads[playerTeam]??0)>0)return'未裝彈，正返航補彈'
  if(game.nuclearBombQueue[playerTeam])return'未裝彈，核彈製造中，完成後自動補彈'
  return'未裝彈且沒有核彈庫存，先製造核彈'
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Digit7'&&event.code!=='Digit8')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==nuclearCycleGame){nuclearCycleGame=game;lastNuclearCycleId=0}
  if(!game.nuclearEraEnabled){toast('本局未開啟核能時代規則，沒有 B-2 與核彈；Alt+8 核武總覽同樣不適用');return}
  const bombers=ownBombers()
  const stock=game.nuclearWarheads[playerTeam]??0
  const manufacturing=game.nuclearBombQueue[playerTeam]
  if(event.code==='Digit8'&&event.shiftKey){
    const loaded=bombers.filter(unit=>unit.nuclearBombLoaded)
    if(!loaded.length){toast(`目前沒有已裝彈的 B-2（共 ${bombers.length} 架，核彈庫存 ${stock}）；按 Alt+7 逐一檢查裝彈狀態，Alt+8 看核武總覽`);return}
    game.selected=new Set(loaded.map(unit=>unit.id))
    lastNuclearCycleId=loaded[0].id
    renderer.center(loaded[0].x,loaded[0].y)
    toast(`已選取全部已裝彈的 B-2 共 ${loaded.length} 架，鏡頭移到第一架；右鍵可集體移動，核打擊請按 Alt+7 逐一選取單架再按「核打擊」指定爆心`)
    updateHud()
    return
  }
  if(event.code==='Digit8'){
    if(!game.hasTech(playerTeam,'strategic-nuclear-weapons')){
      toast(`核武總覽：尚未研發「戰略核武」（在核電廠研發），還不能生產 B-2 與製造核彈${bombers.length?`；目前有 B-2 ${bombers.length} 架`:''}；Alt+7 巡覽 B-2`)
      return
    }
    const loaded=bombers.filter(unit=>unit.nuclearBombLoaded).length
    const queuedLoaded=game.buildings.filter(building=>building.team===playerTeam).reduce((count,building)=>count+building.queue.filter(item=>item.type==='b2'&&item.nuclearBombLoaded===true).length,0)
    const reloading=bombers.filter(unit=>unit.nuclearReloadRemaining!==undefined)
    const soonest=reloading.length?Math.min(...reloading.map(unit=>unit.nuclearReloadRemaining!)):null
    const knownFallout=game.falloutZones.filter(zone=>game!.isVisible(playerTeam,zone)||zone.sourceTeam!==undefined&&game!.isAlly(playerTeam,zone.sourceTeam)||zone.knownTo?.some(team=>game!.isAlly(playerTeam,team))===true).length
    toast(`核武總覽：核彈庫存 ${stock}／9，B-2 共 ${bombers.length} 架（已裝彈 ${loaded} 架${queuedLoaded?`、訓練佇列中已配置 ${queuedLoaded} 架`:''}、補彈中 ${reloading.length} 架${soonest!==null?`，最快剩 ${Math.ceil(soonest)} 秒`:''}），核彈${manufacturing?`製造中，剩 ${Math.ceil(manufacturing.remaining)} 秒`:'未在製造'}，已知核災焦土 ${knownFallout} 處；Alt+7 逐一巡覽 B-2，Shift+Alt+8 選取全部已裝彈者`)
    updateHud()
    return
  }
  if(!bombers.length){
    toast(game.hasTech(playerTeam,'strategic-nuclear-weapons')?`目前沒有 B-2；在機場生產 B-2（核彈庫存 ${stock}），Alt+8 看核武總覽`:'目前沒有 B-2；先在核電廠研發「戰略核武」，再到機場生產 B-2')
    return
  }
  const current=bombers.findIndex(unit=>unit.id===lastNuclearCycleId)
  const next=bombers[(current+(event.shiftKey?-1:1)+bombers.length)%bombers.length]
  lastNuclearCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  toast(`核武巡覽 ${bombers.indexOf(next)+1}／${bombers.length}：B-2 ${bomberStatus(next)}，耐久 ${Math.ceil(next.hp)}／${Math.ceil(next.maxHp)}，核彈庫存 ${stock}${manufacturing?`，核彈製造剩 ${Math.ceil(manufacturing.remaining)} 秒`:''}；Alt+7 下一架、Shift+Alt+7 上一架，Alt+8 看核武總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('核武巡覽')){
  pauseHelp.textContent+='核武巡覽：按 Alt+7 依就緒程度逐一跳到己方 B-2（Shift+Alt+7 往回，提示裝彈狀態與補彈剩餘秒數），Alt+8 看核武總覽（核彈庫存、已裝彈與補彈中架數、製造進度與已知焦土）；Shift+Alt+8 一次選取全部已裝彈的 B-2。'
}

// 第 46 輪：盟友巡覽與盟友總覽（不新增按鈕）
// 2v2／3v3／4v4 隊伍戰時，盟友主城在哪、耐久剩多少、發展
// 到哪個時代、兵力多少，原本要自己拖鏡頭找或開戰況面板
// 逐一對照，盟友被打時也難以及時發現要不要支援。Alt+數字
// 已用滿，借用 Alt+L／K：按 Alt+L 依主城耐久比例由低到高
// （最危險優先）逐一跳到盟友主城（Shift+Alt+L 往回），只
// 移動鏡頭不選取盟友單位，提示名稱、勢力、時代、主城耐久、
// 人口與作戰單位數；Alt+K 看盟友總覽（每位盟友時代、主城
// 耐久、人口、作戰單位與建築各多少）；Shift+Alt+K 直接跳到
// 主城最危險的盟友。盟友單位與建築本來就與己方共享視野，
// 只彙總看得到的資訊，不顯示盟友資源存量；名單每次按鍵
// 重新計算，盟友被淘汰自動校正，新戰局巡覽位置自動重置。
// 全部是本機鏡頭狀態，不下命令、不影響平衡與同步格式；
// 暫停、重播、輸入框與對話框中不觸發。
let allyCycleGame:unknown=null,lastAllyCycleTeam=-1
function allyTeams(){
  if(!game)return[]
  return game.factions.map((_,team)=>team as Team).filter(team=>team!==playerTeam&&game!.isAlly(playerTeam,team))
}
function allySummary(team:Team){
  const buildings=game!.buildings.filter(building=>building.team===team&&building.hp>0)
  const units=game!.units.filter(unit=>unit.team===team&&unit.hp>0)
  const hq=buildings.find(building=>building.type==='hq'&&building.progress>=1)
  const anchor=hq??buildings[0]??units[0]
  const combat=units.filter(unit=>unit.type!=='worker'&&unit.type!=='priest'&&unit.embarkedOn===null).length
  return{team,hq,anchor,buildings:buildings.length,combat,workers:units.filter(unit=>unit.type==='worker').length,eliminated:!buildings.length&&!units.length}
}
function allyLabel(team:Team){
  return `${game!.playerNames[team]??`隊伍 ${team+1}`}（${FACTIONS[game!.factions[team]].name}）`
}
function allyStatusText(summary:ReturnType<typeof allySummary>){
  if(summary.eliminated)return'已被淘汰'
  const hqText=summary.hq?`主城耐久 ${Math.round(summary.hq.hp/summary.hq.maxHp*100)}%`:'主城已倒，靠剩餘建築與部隊撐著'
  return`${ERAS[game!.era[summary.team]]}，${hqText}，人口 ${game!.population(summary.team)}／${game!.populationCap(summary.team)}，作戰單位 ${summary.combat} 名、拓荒者 ${summary.workers} 名、建築 ${summary.buildings} 座`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyL'&&event.code!=='KeyK')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==allyCycleGame){allyCycleGame=game;lastAllyCycleTeam=-1}
  const allies=allyTeams().map(allySummary)
  if(!allies.length){toast('本局沒有盟友：盟友巡覽只在 2v2／3v3／4v4 隊伍戰可用，單人與自由混戰沒有隊友');return}
  const ranked=[...allies].sort((a,b)=>(a.hq?a.hq.hp/a.hq.maxHp:a.eliminated?2:0)-(b.hq?b.hq.hp/b.hq.maxHp:b.eliminated?2:0)||a.team-b.team)
  if(event.code==='KeyK'&&!event.shiftKey){
    toast(`盟友總覽：${ranked.map(summary=>`${allyLabel(summary.team)} ${allyStatusText(summary)}`).join('；')}。按 Alt+L 逐一跳到盟友主城，Shift+Alt+K 跳到主城最危險的盟友`)
    updateHud()
    return
  }
  const jumpTo=(summary:ReturnType<typeof allySummary>,prefix:string)=>{
    lastAllyCycleTeam=summary.team
    if(summary.anchor)renderer.center(summary.anchor.x,summary.anchor.y)
    toast(`${prefix}：${allyLabel(summary.team)} ${allyStatusText(summary)}${summary.hq&&summary.hq.hp/summary.hq.maxHp<=0.5?'，主城已經很危險，考慮派部隊支援':''}；Alt+L 下一位盟友、Shift+Alt+L 上一位，Alt+K 看盟友總覽`)
    updateHud()
  }
  if(event.code==='KeyK'){
    const endangered=ranked.find(summary=>!summary.eliminated)
    if(!endangered){toast('盟友都已被淘汰，沒有可支援的盟友主城');return}
    jumpTo(endangered,'主城最危險的盟友')
    return
  }
  const current=ranked.findIndex(summary=>summary.team===lastAllyCycleTeam)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  jumpTo(next,`盟友巡覽 ${ranked.indexOf(next)+1}／${ranked.length}`)
})
if(pauseHelp&&!pauseHelp.textContent?.includes('盟友巡覽')){
  pauseHelp.textContent+='盟友巡覽：隊伍戰時按 Alt+L 依主城耐久由低到高逐一跳到盟友主城（Shift+Alt+L 往回，只移動鏡頭，提示時代、主城耐久、人口與兵力），Alt+K 看盟友總覽；Shift+Alt+K 直接跳到主城最危險的盟友。'
}

// 第 47 輪：市場巡覽與市場總覽（不新增按鈕）
// 市場有五種交易，原本要切到市場分頁逐張看卡片才知道
// 哪種換得起、換完還剩多少，缺某種資源時也不知道該用
// 哪種交易補。Alt+數字與 Alt+L／K 已用滿，借用 Alt+J／H：
// 按 Alt+J 依「現在換得起優先」逐一巡覽五種交易
// （Shift+Alt+J 往回），切到既有的市場分頁，提示匯率、
// 目前存量與最多可交易幾次，換不起時明說原因；Alt+H 看
// 市場總覽（是否已解鎖、五種交易各可換幾次、下一時代還
// 缺哪種資源、可用哪種交易補）；Shift+Alt+H 直接切到市場
// 分頁並指出補下一時代缺口最合適的交易。只切分頁與提示，
// 不自動交易、不下命令、不影響平衡與同步格式；名單每次
// 按鍵重新計算，新戰局巡覽位置自動重置；暫停、重播、
// 輸入框與對話框中不觸發。
let marketCycleGame:unknown=null,lastMarketDeal=''
function marketOffers(){
  const unlocked=game!.hasTech(playerTeam,'trade')
  const offers:Array<{deal:TradeDeal;name:string;from:Resource;amount:number;to:Resource;receive:number}>=[
    {deal:'food-metal',name:'糧換金屬',from:'food',amount:180,to:'metal',receive:60},
    {deal:'wood-energy',name:'木材換能源',from:'wood',amount:180,to:'fuel',receive:45},
    {deal:'metal-food',name:'金屬換糧',from:'metal',amount:70,to:'food',receive:170},
    {deal:'metal-wood',name:game!.mapId==='isles'&&!unlocked?'群島應急木材採購':'金屬換木材',from:'metal',amount:unlocked?160:240,to:'wood',receive:unlocked?100:120},
    {deal:'food-wood',name:unlocked?'糧食換木材':'群島食物應急換木材',from:'food',amount:unlocked?300:500,to:'wood',receive:100}
  ]
  return offers.map(offer=>{
    const reason=game!.tradeFailureReason(offer.deal,playerTeam)
    const times=reason?0:Math.floor(game!.wallets[playerTeam][offer.from]/offer.amount)
    return{...offer,reason,times}
  })
}
function marketNextEraShortfalls(){
  const next=game!.era[playerTeam]+1
  if(next>game!.maxEra||game!.eraQueue[playerTeam])return[]
  return (Object.keys(RESOURCE_NAMES) as Resource[])
    .filter(resource=>ERA_COST[next][resource]>game!.wallets[playerTeam][resource])
    .map(resource=>({resource,shortfall:Math.ceil(ERA_COST[next][resource]-game!.wallets[playerTeam][resource])}))
}
function openMarketTab(){
  tab='market'
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach(button=>{
    const active=button.dataset.tab==='market'
    button.classList.toggle('active',active)
    button.setAttribute('aria-selected',String(active))
  })
  renderCommands()
  updateHud()
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyJ'&&event.code!=='KeyH')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==marketCycleGame){marketCycleGame=game;lastMarketDeal=''}
  const offers=marketOffers()
  const unlocked=game.hasTech(playerTeam,'trade')
  const shortfalls=marketNextEraShortfalls()
  const shortfallText=shortfalls.length?`升${ERAS[game.era[playerTeam]+1]}還缺${shortfalls.map(item=>`${RESOURCE_NAMES[item.resource]} ${item.shortfall}`).join('、')}`:game.eraQueue[playerTeam]?'時代升級進行中':game.era[playerTeam]>=game.maxEra?'已達最高時代':'下一時代資源已齊'
  if(event.code==='KeyH'&&!event.shiftKey){
    toast(`市場總覽：${unlocked?'已研發「區域貿易」，五種交易都可用':game.mapId==='isles'?'尚未研發「區域貿易」，群島可先用兩種應急換木材交易':'尚未研發「區域貿易」（現代時代在鍛造廠研發），市場還不能用'}；${offers.map(offer=>`${offer.name}可換 ${offer.times} 次`).join('、')}；${shortfallText}。按 Alt+J 逐一巡覽，Shift+Alt+H 切到市場分頁看補缺口的交易`)
    updateHud()
    return
  }
  if(event.code==='KeyH'){
    openMarketTab()
    const needed=shortfalls.map(item=>offers.filter(offer=>offer.to===item.resource&&offer.times>0).sort((a,b)=>b.times*b.receive-a.times*a.receive)[0]).find(Boolean)
    toast(needed?`已切到市場分頁：${shortfallText}，可用「${needed.name}」補（支付 ${needed.amount} ${RESOURCE_NAMES[needed.from]}取得 ${needed.receive} ${RESOURCE_NAMES[needed.to]}，目前可換 ${needed.times} 次），點卡片交易、Shift+點一次換 5 次`:`已切到市場分頁：${shortfallText}${shortfalls.length?'，目前沒有換得起的交易能補這些缺口，先派拓荒者採集':''}；Alt+J 逐一巡覽五種交易`)
    return
  }
  const ranked=[...offers].sort((a,b)=>Number(b.times>0)-Number(a.times>0)||b.times-a.times)
  const current=ranked.findIndex(offer=>offer.deal===lastMarketDeal)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastMarketDeal=next.deal
  openMarketTab()
  toast(`市場巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${next.name}，支付 ${next.amount} ${RESOURCE_NAMES[next.from]}取得 ${next.receive} ${RESOURCE_NAMES[next.to]}，目前${RESOURCE_NAMES[next.from]} ${Math.floor(game.wallets[playerTeam][next.from])}、${RESOURCE_NAMES[next.to]} ${Math.floor(game.wallets[playerTeam][next.to])}${next.times?`，最多可換 ${next.times} 次，點市場卡片交易`:`，現在換不起：${next.reason||'資源不足'}`}；Alt+J 下一種、Shift+Alt+J 上一種，Alt+H 看市場總覽`)
})
if(pauseHelp&&!pauseHelp.textContent?.includes('市場巡覽')){
  pauseHelp.textContent+='市場巡覽：按 Alt+J 依現在換得起優先逐一巡覽五種市場交易（Shift+Alt+J 往回，切到市場分頁並提示匯率與可換次數），Alt+H 看市場總覽（是否解鎖、各交易可換幾次、下一時代缺口）；Shift+Alt+H 切到市場分頁並指出補缺口的交易。'
}

// 第 48 輪：駐防巡覽與駐防總覽（不新增按鈕）
// 巡邏（P）、守衛（G）與原地待命（H）的部隊散在防線上，哪名
// 受損、巡邏路線多長、守衛點離部隊多遠，原本要逐一點擊才
// 知道，R 閒置巡覽又刻意排除駐防部隊。Alt+數字與 Alt+L／K／
// J／H 已用滿，借用 Alt+G／F：按 Alt+G 依耐久比例由低到高
// 逐一跳到駐防部隊（Shift+Alt+G 往回），選取並移動鏡頭，提示
// 駐防方式、耐久與交戰狀態；Alt+F 駐防總覽（巡邏／守衛各幾
// 名、陸海空分布、受損幾名與最弱一名）；Shift+Alt+F 一次選取
// 全部駐防部隊，方便集體調防。全部是本機選取與鏡頭狀態，不下
// 命令、不影響平衡與同步格式；暫停、重播、輸入框與對話框中
// 不觸發。
let garrisonCycleGame:unknown=null,lastGarrisonCycleId=0
function ownGarrisonUnits(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type!=='worker'&&unit.type!=='transport'&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&(unit.behavior==='patrol'||unit.behavior==='defense'||unit.patrol!==undefined||unit.guardPoint!==undefined))
}
function garrisonModeText(unit:UnitState){
  if(unit.patrol||unit.behavior==='patrol'){
    const route=unit.patrol?Math.round(Math.hypot(unit.patrol.destination.x-unit.patrol.origin.x,unit.patrol.destination.y-unit.patrol.origin.y)):0
    return route?`巡邏中（路線長約 ${route}）`:'巡邏中'
  }
  const away=unit.guardPoint?Math.round(Math.hypot(unit.guardPoint.x-unit.x,unit.guardPoint.y-unit.y)):0
  return away>40?`守衛中（離守衛點約 ${away}，正在返回）`:'守衛中（已就位）'
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyG'&&event.code!=='KeyF')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==garrisonCycleGame){garrisonCycleGame=game;lastGarrisonCycleId=0}
  const garrison=ownGarrisonUnits()
  if(!garrison.length){toast('目前沒有駐防部隊：選取作戰部隊後按 P 巡邏、G 守衛指定位置，或 H 原地待命；Alt+G 逐一巡覽駐防部隊');return}
  const ranked=[...garrison].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyF'&&!event.shiftKey){
    const patrol=garrison.filter(unit=>unit.patrol||unit.behavior==='patrol').length
    const domains=(['land','sea','air'] as const).map(domain=>({domain,count:garrison.filter(unit=>UNIT[unit.type].domain===domain).length})).filter(item=>item.count)
    const domainNames={land:'陸軍',sea:'海軍',air:'空軍'}
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    const weakest=ranked[0]
    toast(`駐防總覽：巡邏 ${patrol} 名、守衛 ${garrison.length-patrol} 名（${domains.map(item=>`${domainNames[item.domain]} ${item.count}`).join('、')}），受損 ${damaged.length} 名${damaged.length?`，最弱的是${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）`:'，全部完好'}。按 Alt+G 逐一檢查駐防部隊，Shift+Alt+F 一次選取全部駐防部隊`)
    updateHud()
    return
  }
  if(event.code==='KeyF'){
    game.selected=new Set(garrison.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${garrison.length} 名駐防部隊，鏡頭移到最弱的${UNIT_NAMES[ranked[0].type]}（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%）；右鍵可集體調防，Shift+H 恢復主動攻擊`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastGarrisonCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastGarrisonCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`駐防巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${UNIT_NAMES[next.type]}${garrisonModeText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${next.targetId!==null&&next.targetId!==undefined?'，交戰中':''}${ratio<=0.3?'，快陣亡了，考慮撤退治療或派增援':ratio<=0.5?'，已受損，留意這段防線':''}；Alt+G 下一名、Shift+Alt+G 上一名，Alt+F 看駐防總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('駐防巡覽')){
  pauseHelp.textContent+='駐防巡覽：按 Alt+G 依耐久由低到高逐一跳到巡邏／守衛／原地待命的部隊（Shift+Alt+G 往回，提示駐防方式、耐久與交戰狀態），Alt+F 看駐防總覽（巡邏／守衛數量、陸海空分布與最弱一名）；Shift+Alt+F 一次選取全部駐防部隊集體調防。'
}


// 第 49 輪：巨神兵巡覽與維修總覽（不新增按鈕）
// 巨神兵造價高、移動慢，受損後要自己右鍵點機甲工坊才會返修，
// 哪架在維修、還剩幾秒修滿、哪架受損卻沒返修，原本要逐一
// 選取才看得到，受損巡覽（T）也分不出維修狀態。Alt+數字與
// Alt+F／G／H／J／K／L 已用滿，借用 Alt+M／N：按 Alt+M 依
// 耐久比例由低到高逐一跳到巨神兵（Shift+Alt+M 往回），選取
// 並移動鏡頭，提示維修狀態與修滿秒數；Alt+N 維修總覽（工坊
// 座數、維修中／返修中／受損未返修／完好各幾架、生產佇列）；
// Shift+Alt+N 一次選取全部巨神兵，方便集體調動。全部是本機
// 選取與鏡頭狀態，不下命令、不影響平衡與同步格式；暫停、
// 重播、輸入框與對話框中不觸發。
let mechCycleGame:unknown=null,lastMechCycleId=0
function ownMechs(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='giant-mech'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function ownMechYards(){
  return game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type==='mech-yard')
}
function mechStatusText(unit:UnitState){
  const repairSeconds=Math.ceil((unit.maxHp-unit.hp)/MECH_REPAIR_RATE)
  if(unit.repairBuildingId!==undefined){
    const yard=game!.buildings.find(building=>building.id===unit.repairBuildingId&&building.hp>0&&building.progress>=1)
    if(!yard)return '等待可用機甲工坊維修'
    const away=Math.round(Math.hypot(unit.x-yard.x,unit.y-yard.y))
    return away<=BUILDING['mech-yard'].radius+70?`機甲工坊維修中，約 ${repairSeconds} 秒修滿`:`正返回機甲工坊（距工坊約 ${away}），進場後約 ${repairSeconds} 秒修滿`
  }
  if(unit.hp>=unit.maxHp)return '耐久完好'
  return ownMechYards().some(building=>building.progress>=1)?`受損未返修，右鍵點機甲工坊返修（約 ${repairSeconds} 秒修滿）`:'受損，且沒有可用的機甲工坊維修'
}
function mechNoneText(){
  if(!game!.nuclearEraEnabled)return '本局未開啟核能時代規則，沒有巨神兵；Alt+M 在核能時代巡覽巨神兵'
  if(!game!.hasTech(playerTeam,'giant-mech-engineering'))return '目前沒有巨神兵：進入核能時代後在核電廠研發「巨神兵工程」，再建造機甲工坊生產；Alt+M 逐一巡覽巨神兵'
  const yards=ownMechYards()
  if(!yards.length)return '目前沒有巨神兵，也沒有機甲工坊：先建造機甲工坊生產巨神兵；Alt+M 逐一巡覽巨神兵'
  const queued=yards.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='giant-mech').length,0)
  return queued?`巨神兵生產中（佇列 ${queued} 架），完成後按 Alt+M 巡覽`:'目前沒有巨神兵：選取機甲工坊生產，右鍵點工坊可讓受損巨神兵返修；Alt+M 逐一巡覽巨神兵'
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyM'&&event.code!=='KeyN')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==mechCycleGame){mechCycleGame=game;lastMechCycleId=0}
  const mechs=ownMechs()
  if(!mechs.length){toast(mechNoneText());return}
  const ranked=[...mechs].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyN'&&!event.shiftKey){
    const yards=ownMechYards()
    const readyYards=yards.filter(building=>building.progress>=1).length
    const queued=yards.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='giant-mech').length,0)
    const repairing=mechs.filter(unit=>unit.repairBuildingId!==undefined&&game!.buildings.some(building=>building.id===unit.repairBuildingId&&building.hp>0&&building.progress>=1&&Math.hypot(unit.x-building.x,unit.y-building.y)<=BUILDING['mech-yard'].radius+70)).length
    const returning=mechs.filter(unit=>unit.repairBuildingId!==undefined).length-repairing
    const damagedIdle=mechs.filter(unit=>unit.repairBuildingId===undefined&&unit.hp<unit.maxHp).length
    const full=mechs.filter(unit=>unit.hp>=unit.maxHp).length
    const weakest=ranked[0]
    toast(`維修總覽：巨神兵 ${mechs.length} 架，機甲工坊 ${readyYards} 座可用${yards.length>readyYards?`（另 ${yards.length-readyYards} 座施工中）`:''}${queued?`，生產佇列 ${queued} 架`:''}；維修中 ${repairing} 架、返修中 ${returning} 架、受損未返修 ${damagedIdle} 架、完好 ${full} 架，最弱一架耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%。按 Alt+M 逐一檢查巨神兵，Shift+Alt+N 一次選取全部巨神兵`)
    updateHud()
    return
  }
  if(event.code==='KeyN'){
    game.selected=new Set(mechs.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${mechs.length} 架巨神兵，鏡頭移到最弱一架（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${mechStatusText(ranked[0])}）；右鍵集體調動，右鍵點機甲工坊讓受損者返修`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastMechCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastMechCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`巨神兵巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%），${mechStatusText(next)}${next.targetId!==null&&next.targetId!==undefined?'，交戰中':''}${ratio<=0.3&&next.repairBuildingId===undefined?'，快被摧毀了，考慮撤退返修':''}；Alt+M 下一架、Shift+Alt+M 上一架，Alt+N 看維修總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('巨神兵巡覽')){
  pauseHelp.textContent+='巨神兵巡覽：按 Alt+M 依耐久由低到高逐一跳到巨神兵（Shift+Alt+M 往回，提示維修狀態與修滿秒數），Alt+N 看維修總覽（工坊座數、維修中／返修中／受損未返修／完好各幾架）；Shift+Alt+N 一次選取全部巨神兵集體調動。'
}


// 第 50 輪：防空巡覽與防空總覽（不新增按鈕）
// 防空砲車是地面部隊裡唯一能打空中單位的兵種（其他陸軍
// 選取敵機時會被略過），射程 205、速度慢，哪輛受損、哪輛
// 正在接戰敵機、主城上空有沒有被防空火力覆蓋，原本要逐一
// 選取才看得到，受損巡覽（T）與駐防巡覽（Alt+G）也分不出
// 防空覆蓋。Alt+數字與 Alt+F／G／H／J／K／L／M／N 已用滿，
// 借用 Alt+A／Z：按 Alt+A 依耐久比例由低到高逐一跳到防空
// 砲車（Shift+Alt+A 往回），選取並移動鏡頭，提示接戰狀態、
// 駐防方式與距主城距離（射程內明說已覆蓋主城上空）；Alt+Z
// 防空總覽（防空砲車輛數、生產佇列、接戰中／受損各幾輛、
// 主城覆蓋與否，另計防禦塔／截擊機／防空驅逐艦等其他防空
// 力量）；Shift+Alt+Z 一次選取全部防空砲車，方便集體調防。
// 全部是本機選取與鏡頭狀態，不下命令、不影響平衡與同步
// 格式；暫停、重播、輸入框與對話框中不觸發。
let antiAirCycleGame:unknown=null,lastAntiAirCycleId=0
function ownAntiAirVehicles(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='aa-vehicle'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function ownHeadquarters(){
  return game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type==='hq'&&building.progress>=1)
}
function antiAirStatusText(unit:UnitState){
  const target=unit.targetId!==null&&unit.targetId!==undefined?game!.units.find(other=>other.id===unit.targetId&&other.hp>0):undefined
  if(target&&UNIT[target.type].domain==='air')return `正接戰敵方${UNIT_NAMES[target.type]}`
  if(unit.patrol||unit.behavior==='patrol')return '巡邏防空'
  if(unit.guardPoint||unit.behavior==='defense')return '守衛防空'
  if(target)return `正攻擊敵方${UNIT_NAMES[target.type]}`
  return unit.target?'移動中':'待命'
}
function antiAirNoneText(){
  if(game!.era[playerTeam]<UNIT['aa-vehicle'].era)return `目前沒有防空砲車：進入${ERAS[UNIT['aa-vehicle'].era]}後在${BUILDING_NAMES[UNIT['aa-vehicle'].home]}生產（地面唯一能打空中單位的兵種）；Alt+A 逐一巡覽防空砲車`
  const forges=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT['aa-vehicle'].home)
  if(!forges.length)return `目前沒有防空砲車，也沒有${BUILDING_NAMES[UNIT['aa-vehicle'].home]}：先建造${BUILDING_NAMES[UNIT['aa-vehicle'].home]}生產防空砲車；Alt+A 逐一巡覽防空砲車`
  const queued=forges.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='aa-vehicle').length,0)
  return queued?`防空砲車生產中（佇列 ${queued} 輛），完成後按 Alt+A 巡覽`:`目前沒有防空砲車：選取${BUILDING_NAMES[UNIT['aa-vehicle'].home]}生產，部署在主城與重要建築附近防範空襲；Alt+A 逐一巡覽防空砲車`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyA'&&event.code!=='KeyZ')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==antiAirCycleGame){antiAirCycleGame=game;lastAntiAirCycleId=0}
  const vehicles=ownAntiAirVehicles()
  if(!vehicles.length){toast(antiAirNoneText());return}
  const ranked=[...vehicles].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  const headquarters=ownHeadquarters()
  const range=UNIT['aa-vehicle'].range
  const covering=vehicles.filter(unit=>headquarters.some(hq=>Math.hypot(unit.x-hq.x,unit.y-hq.y)<=range))
  if(event.code==='KeyZ'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT['aa-vehicle'].home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='aa-vehicle').length,0)
    const engaging=vehicles.filter(unit=>{const foe=unit.targetId!==null&&unit.targetId!==undefined?game!.units.find(other=>other.id===unit.targetId&&other.hp>0):undefined;return foe!==undefined&&UNIT[foe.type].domain==='air'}).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    const towers=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type==='tower'&&building.progress>=1).length
    const interceptors=game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='interceptor').length
    const destroyers=game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='destroyer'&&unit.embarkedOn===null).length
    toast(`防空總覽：防空砲車 ${vehicles.length} 輛${queued?`（生產佇列 ${queued} 輛）`:''}，接戰敵機 ${engaging} 輛、受損 ${damaged.length} 輛${damaged.length?`，最弱一輛耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}；${headquarters.length?(covering.length?`主城上空已有 ${covering.length} 輛防空砲車覆蓋（射程 ${range}）`:'主城上空還沒有防空砲車覆蓋，考慮調一輛回主城附近'):'目前沒有完工的主城'}；其他防空力量：防禦塔 ${towers} 座、截擊機 ${interceptors} 架、防空驅逐艦 ${destroyers} 艘。按 Alt+A 逐一檢查防空砲車，Shift+Alt+Z 一次選取全部防空砲車`)
    updateHud()
    return
  }
  if(event.code==='KeyZ'){
    game.selected=new Set(vehicles.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${vehicles.length} 輛防空砲車，鏡頭移到最弱一輛（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${antiAirStatusText(ranked[0])}）；右鍵集體調防，G 守衛主城上空`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastAntiAirCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastAntiAirCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  const nearestHq=headquarters.length?Math.round(Math.min(...headquarters.map(hq=>Math.hypot(next.x-hq.x,next.y-hq.y)))):null
  toast(`防空巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${antiAirStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${nearestHq===null?'':nearestHq<=range?`，距主城約 ${nearestHq}，已覆蓋主城上空`:`，距主城約 ${nearestHq}，不在主城防空射程（${range}）內`}${ratio<=0.3?'，快被摧毀了，考慮撤退治療或派增援':''}；Alt+A 下一輛、Shift+Alt+A 上一輛，Alt+Z 看防空總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('防空巡覽')){
  pauseHelp.textContent+='防空巡覽：按 Alt+A 依耐久由低到高逐一跳到防空砲車（Shift+Alt+A 往回，提示接戰狀態與是否覆蓋主城上空），Alt+Z 看防空總覽（輛數、接戰／受損、主城覆蓋與其他防空力量）；Shift+Alt+Z 一次選取全部防空砲車集體調防。'
}


// 第 51 輪：攻城巡覽與攻城總覽（不新增按鈕）
// 野戰炮打建築有 1.8 倍傷害、射程 270，是地面攻城主力，但
// 移動速度 38 為陸軍最慢、裝填 3.1 秒、又被騎兵剋制（1.45
// 倍），哪門正在轟建築、哪門落單沒護衛、哪門受損，原本要
// 逐一選取才看得到，受損巡覽（T）與駐防巡覽（Alt+G）也分
// 不出攻城狀態。Alt+數字與 Alt+A／F／G／H／J／K／L／M／N／Z
// 已用滿，借用 Alt+C／V（Cannon）：按 Alt+C 依耐久比例由低
// 到高逐一跳到野戰炮（Shift+Alt+C 往回），選取並移動鏡頭，
// 提示轟擊／接戰狀態、裝填秒數與護衛情形（附近 260 內沒有
// 己方陸上作戰單位明說落單、提防騎兵）；Alt+V 攻城總覽
// （野戰炮門數、生產佇列、轟建築／接戰部隊／落單／受損各
// 幾門）；Shift+Alt+V 一次選取全部野戰炮，方便集體推進或
// 撤退。全部是本機選取與鏡頭狀態，不下命令、不影響平衡與
// 同步格式；暫停、重播、輸入框與對話框中不觸發。
let cannonCycleGame:unknown=null,lastCannonCycleId=0
function ownCannons(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='cannon'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function cannonEscorted(unit:UnitState){
  return game!.units.some(other=>other.id!==unit.id&&other.team===playerTeam&&other.hp>0&&other.type!=='worker'&&other.type!=='priest'&&other.type!=='cannon'&&UNIT[other.type].domain==='land'&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function cannonStatusText(unit:UnitState){
  if(unit.targetId!==null&&unit.targetId!==undefined){
    const building=game!.buildings.find(other=>other.id===unit.targetId&&other.hp>0)
    if(building)return `正轟擊敵方${BUILDING_NAMES[building.type]}（打建築 1.8 倍傷害）`
    const foe=game!.units.find(other=>other.id===unit.targetId&&other.hp>0)
    if(foe)return `正攻擊敵方${UNIT_NAMES[foe.type]}`
  }
  if(unit.patrol||unit.behavior==='patrol')return '巡邏中'
  if(unit.guardPoint||unit.behavior==='defense')return '守衛中'
  return unit.target?'移動中（速度慢，跟不上主力）':'待命'
}
function cannonNoneText(){
  if(game!.era[playerTeam]<UNIT.cannon.era)return `目前沒有野戰炮：進入${ERAS[UNIT.cannon.era]}後在${BUILDING_NAMES[UNIT.cannon.home]}生產（打建築 1.8 倍傷害的攻城主力）；Alt+C 逐一巡覽野戰炮`
  const forges=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.cannon.home)
  if(!forges.length)return `目前沒有野戰炮，也沒有${BUILDING_NAMES[UNIT.cannon.home]}：先建造${BUILDING_NAMES[UNIT.cannon.home]}生產野戰炮；Alt+C 逐一巡覽野戰炮`
  const queued=forges.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='cannon').length,0)
  return queued?`野戰炮生產中（佇列 ${queued} 門），完成後按 Alt+C 巡覽`:`目前沒有野戰炮：選取${BUILDING_NAMES[UNIT.cannon.home]}生產，攻城時派步兵護衛、提防騎兵突襲；Alt+C 逐一巡覽野戰炮`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyC'&&event.code!=='KeyV')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==cannonCycleGame){cannonCycleGame=game;lastCannonCycleId=0}
  const cannons=ownCannons()
  if(!cannons.length){toast(cannonNoneText());return}
  const ranked=[...cannons].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyV'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.cannon.home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='cannon').length,0)
    const shelling=cannons.filter(unit=>unit.targetId!==null&&unit.targetId!==undefined&&game!.buildings.some(building=>building.id===unit.targetId&&building.hp>0)).length
    const fighting=cannons.filter(unit=>unit.targetId!==null&&unit.targetId!==undefined&&game!.units.some(foe=>foe.id===unit.targetId&&foe.hp>0)).length
    const unescorted=cannons.filter(unit=>!cannonEscorted(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`攻城總覽：野戰炮 ${cannons.length} 門${queued?`（生產佇列 ${queued} 門）`:''}，轟擊建築 ${shelling} 門、攻擊部隊 ${fighting} 門，落單沒護衛 ${unescorted} 門${unescorted?'（提防騎兵突襲，派步兵護衛）':''}，受損 ${damaged.length} 門${damaged.length?`，最弱一門耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}。按 Alt+C 逐一檢查野戰炮，Shift+Alt+V 一次選取全部野戰炮`)
    updateHud()
    return
  }
  if(event.code==='KeyV'){
    game.selected=new Set(cannons.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${cannons.length} 門野戰炮，鏡頭移到最弱一門（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${cannonStatusText(ranked[0])}）；右鍵集體推進攻城或撤退，記得派部隊護衛`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastCannonCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastCannonCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`攻城巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${cannonStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${next.attackTimer>0.05?`，裝填中還剩約 ${next.attackTimer.toFixed(1)} 秒`:''}${cannonEscorted(next)?'，附近有己方部隊護衛':'，附近沒有己方陸上部隊護衛，提防騎兵突襲'}${ratio<=0.3?'，快被摧毀了，考慮撤退治療或派增援':''}；Alt+C 下一門、Shift+Alt+C 上一門，Alt+V 看攻城總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('攻城巡覽')){
  pauseHelp.textContent+='攻城巡覽：按 Alt+C 依耐久由低到高逐一跳到野戰炮（Shift+Alt+C 往回，提示轟擊狀態、裝填秒數與是否落單沒護衛），Alt+V 看攻城總覽（門數、轟建築／接戰／落單／受損各幾門）；Shift+Alt+V 一次選取全部野戰炮集體推進或撤退。'
}

// 第 52 輪：騎兵巡覽與騎兵總覽（不新增按鈕）
// 騎兵速度 122 為陸軍最快、剋弓箭兵與野戰炮（1.45 倍），
// 是突襲與追擊主力，但被步兵剋制（步兵打騎兵 1.25 倍）、
// 每名佔人口 2，哪名正在突襲、哪名被步兵纏住、哪名受損，
// 原本要逐一選取才看得到，閒置巡覽（R）與受損巡覽（T）
// 也分不出騎兵狀態。Alt+數字與 Alt+A／C／F／G／H／J／K／L／
// M／N／V／Z 已用滿，借用 Alt+D／E（Dash 疾馳）：按 Alt+D
// 依耐久比例由低到高逐一跳到騎兵（Shift+Alt+D 往回），選取
// 並移動鏡頭，提示突襲／接戰狀態與附近可見敵方步兵威脅
// （只看 isVisible 敵人，不洩漏迷霧）；Alt+E 騎兵總覽（名
// 數、生產佇列、突襲弓箭兵／野戰炮、被步兵纏住、受損各幾
// 名）；Shift+Alt+E 一次選取全部騎兵，方便集體突襲或撤退。
// 全部是本機選取與鏡頭狀態，不下命令、不影響平衡與同步格
// 式；暫停、重播、輸入框與對話框中不觸發。
let cavalryCycleGame:unknown=null,lastCavalryCycleId=0
function ownCavalry(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='cavalry'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function cavalryThreatened(unit:UnitState){
  return game!.units.some(other=>other.hp>0&&other.type==='infantry'&&!game!.isAlly(playerTeam,other.team)&&game!.isVisible(playerTeam,other)&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function cavalryStatusText(unit:UnitState){
  if(unit.targetId!==null&&unit.targetId!==undefined){
    const foe=game!.units.find(other=>other.id===unit.targetId&&other.hp>0)
    if(foe)return foe.type==='archer'||foe.type==='cannon'?`正突襲敵方${UNIT_NAMES[foe.type]}（剋制 1.45 倍）`:`正攻擊敵方${UNIT_NAMES[foe.type]}${foe.type==='infantry'?'（步兵剋騎兵，小心）':''}`
    const building=game!.buildings.find(other=>other.id===unit.targetId&&other.hp>0)
    if(building)return `正攻擊敵方${BUILDING_NAMES[building.type]}`
  }
  if(unit.patrol||unit.behavior==='patrol')return '巡邏中'
  if(unit.guardPoint||unit.behavior==='defense')return '守衛中'
  return unit.target?'疾馳移動中（陸軍最快）':'待命'
}
function cavalryNoneText(){
  if(game!.era[playerTeam]<UNIT.cavalry.era)return `目前沒有騎兵：進入${ERAS[UNIT.cavalry.era]}後在${BUILDING_NAMES[UNIT.cavalry.home]}生產（陸軍最快，剋弓箭兵與野戰炮）；Alt+D 逐一巡覽騎兵`
  const stables=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.cavalry.home)
  if(!stables.length)return `目前沒有騎兵，也沒有${BUILDING_NAMES[UNIT.cavalry.home]}：先建造${BUILDING_NAMES[UNIT.cavalry.home]}生產騎兵；Alt+D 逐一巡覽騎兵`
  const queued=stables.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='cavalry').length,0)
  return queued?`騎兵生產中（佇列 ${queued} 名），完成後按 Alt+D 巡覽`:`目前沒有騎兵：選取${BUILDING_NAMES[UNIT.cavalry.home]}生產，突襲弓箭兵與野戰炮、避開步兵；Alt+D 逐一巡覽騎兵`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyD'&&event.code!=='KeyE')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==cavalryCycleGame){cavalryCycleGame=game;lastCavalryCycleId=0}
  const cavalry=ownCavalry()
  if(!cavalry.length){toast(cavalryNoneText());return}
  const ranked=[...cavalry].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyE'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.cavalry.home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='cavalry').length,0)
    const raiding=cavalry.filter(unit=>unit.targetId!==null&&unit.targetId!==undefined&&game!.units.some(foe=>foe.id===unit.targetId&&foe.hp>0&&(foe.type==='archer'||foe.type==='cannon'))).length
    const threatened=cavalry.filter(unit=>cavalryThreatened(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`騎兵總覽：騎兵 ${cavalry.length} 名${queued?`（生產佇列 ${queued} 名）`:''}，突襲弓箭兵／野戰炮 ${raiding} 名，附近有可見敵方步兵 ${threatened} 名${threatened?'（步兵剋騎兵，考慮拉開）':''}，受損 ${damaged.length} 名${damaged.length?`，最弱一名耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}。按 Alt+D 逐一檢查騎兵，Shift+Alt+E 一次選取全部騎兵`)
    updateHud()
    return
  }
  if(event.code==='KeyE'){
    game.selected=new Set(cavalry.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${cavalry.length} 名騎兵，鏡頭移到最弱一名（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${cavalryStatusText(ranked[0])}）；右鍵集體突襲弓箭兵／野戰炮或撤退，避開步兵`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastCavalryCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastCavalryCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`騎兵巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${cavalryStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${cavalryThreatened(next)?'，附近有可見敵方步兵（剋騎兵），考慮拉開距離':''}${ratio<=0.3?'，快被摧毀了，考慮撤退治療或派增援':''}；Alt+D 下一名、Shift+Alt+D 上一名，Alt+E 看騎兵總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('騎兵巡覽')){
  pauseHelp.textContent+='騎兵巡覽：按 Alt+D 依耐久由低到高逐一跳到騎兵（Shift+Alt+D 往回，提示突襲狀態與附近可見敵方步兵威脅），Alt+E 看騎兵總覽（名數、突襲／受步兵威脅／受損各幾名）；Shift+Alt+E 一次選取全部騎兵集體突襲或撤退。'
}

// 第 53 輪：弓箭兵巡覽與弓箭總覽（不新增按鈕）
// 弓箭兵射程 180、剋步兵（1.35 倍）與拓荒者（1.15 倍），
// 是前期遠程火力主力，但耐久 75 為作戰單位最低、被騎兵
// 剋制（騎兵打弓箭兵 1.45 倍），哪名正在射步兵、哪名被
// 騎兵逼近、哪名受損，原本要逐一選取才看得到，閒置巡覽
// （R）與受損巡覽（T）也分不出弓箭兵狀態。Alt+數字與
// Alt+A／C／D／E／F／G／H／J／K／L／M／N／V／Z 已用滿，
// 借用 Alt+B／R（Bow 弓／Range 射程）：按 Alt+B 依耐久
// 比例由低到高逐一跳到弓箭兵（Shift+Alt+B 往回），選取
// 並移動鏡頭，提示射擊狀態與附近可見敵方騎兵威脅（只看
// isVisible 敵人，不洩漏迷霧）；Alt+R 弓箭總覽（名數、
// 生產佇列、射步兵／受騎兵威脅／受損各幾名）；
// Shift+Alt+R 一次選取全部弓箭兵，方便集體拉開或集火。
// 全部是本機選取與鏡頭狀態，不下命令、不影響平衡與同步
// 格式；暫停、重播、輸入框與對話框中不觸發。
let archerCycleGame:unknown=null,lastArcherCycleId=0
function ownArchers(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='archer'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function archerThreatened(unit:UnitState){
  return game!.units.some(other=>other.hp>0&&other.type==='cavalry'&&!game!.isAlly(playerTeam,other.team)&&game!.isVisible(playerTeam,other)&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function archerStatusText(unit:UnitState){
  if(unit.targetId!==null&&unit.targetId!==undefined){
    const foe=game!.units.find(other=>other.id===unit.targetId&&other.hp>0)
    if(foe)return foe.type==='infantry'?`正射擊敵方步兵（剋制 1.35 倍）`:`正射擊敵方${UNIT_NAMES[foe.type]}${foe.type==='cavalry'?'（騎兵剋弓箭兵，拉開距離）':''}`
    const building=game!.buildings.find(other=>other.id===unit.targetId&&other.hp>0)
    if(building)return `正射擊敵方${BUILDING_NAMES[building.type]}`
  }
  if(unit.patrol||unit.behavior==='patrol')return '巡邏中'
  if(unit.guardPoint||unit.behavior==='defense')return '守衛中'
  return unit.target?'移動中（射程 180，站定後自動射擊）':'待命（射程 180）'
}
function archerNoneText(){
  const ranges=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.archer.home)
  if(!ranges.length)return `目前沒有弓箭兵，也沒有${BUILDING_NAMES[UNIT.archer.home]}：先建造${BUILDING_NAMES[UNIT.archer.home]}生產弓箭兵；Alt+B 逐一巡覽弓箭兵`
  const queued=ranges.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='archer').length,0)
  return queued?`弓箭兵生產中（佇列 ${queued} 名），完成後按 Alt+B 巡覽`:`目前沒有弓箭兵：選取${BUILDING_NAMES[UNIT.archer.home]}生產，射步兵、避開騎兵；Alt+B 逐一巡覽弓箭兵`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyB'&&event.code!=='KeyR')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==archerCycleGame){archerCycleGame=game;lastArcherCycleId=0}
  const archers=ownArchers()
  if(!archers.length){toast(archerNoneText());return}
  const ranked=[...archers].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyR'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.archer.home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='archer').length,0)
    const shooting=archers.filter(unit=>unit.targetId!==null&&unit.targetId!==undefined&&game!.units.some(foe=>foe.id===unit.targetId&&foe.hp>0&&foe.type==='infantry')).length
    const threatened=archers.filter(unit=>archerThreatened(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`弓箭總覽：弓箭兵 ${archers.length} 名${queued?`（生產佇列 ${queued} 名）`:''}，射擊敵方步兵 ${shooting} 名，附近有可見敵方騎兵 ${threatened} 名${threatened?'（騎兵剋弓箭兵，考慮拉開或派步兵護衛）':''}，受損 ${damaged.length} 名${damaged.length?`，最弱一名耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}。按 Alt+B 逐一檢查弓箭兵，Shift+Alt+R 一次選取全部弓箭兵`)
    updateHud()
    return
  }
  if(event.code==='KeyR'){
    game.selected=new Set(archers.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${archers.length} 名弓箭兵，鏡頭移到最弱一名（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${archerStatusText(ranked[0])}）；右鍵集體拉開距離、集火步兵，避開騎兵`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastArcherCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastArcherCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`弓箭巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${archerStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${archerThreatened(next)?'，附近有可見敵方騎兵（剋弓箭兵），考慮拉開距離或派步兵護衛':''}${ratio<=0.3?'，快被摧毀了，考慮撤退治療或派增援':''}；Alt+B 下一名、Shift+Alt+B 上一名，Alt+R 看弓箭總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('弓箭巡覽')){
  pauseHelp.textContent+='弓箭巡覽：按 Alt+B 依耐久由低到高逐一跳到弓箭兵（Shift+Alt+B 往回，提示射擊狀態與附近可見敵方騎兵威脅），Alt+R 看弓箭總覽（名數、射步兵／受騎兵威脅／受損各幾名）；Shift+Alt+R 一次選取全部弓箭兵集體拉開或集火。'
}

// 第 54 輪：步兵巡覽與步兵總覽（不新增按鈕）
// 步兵耐久 115、剋騎兵（1.25 倍），是前期近戰主力與護衛
// 弓箭兵／野戰炮的屏障，但射程只有 24、被弓箭兵剋制
// （弓箭兵打步兵 1.35 倍），哪名正在擋騎兵、哪名被弓箭
// 兵射、哪名受損，原本要逐一選取才看得到，閒置巡覽（R）
// 與受損巡覽（T）也分不出步兵狀態。借用 Alt+I／S
// （Infantry 步兵／Summary 總覽）：按 Alt+I 依耐久比例由
// 低到高逐一跳到步兵（Shift+Alt+I 往回），選取並移動鏡
// 頭，提示接戰狀態與附近可見敵方弓箭兵威脅（只看
// isVisible 敵人，不洩漏迷霧）；Alt+S 步兵總覽（名數、
// 生產佇列、接戰騎兵／受弓箭兵威脅／受損各幾名）；
// Shift+Alt+S 一次選取全部步兵，方便集體護衛或撤退。全
// 部是本機選取與鏡頭狀態，不下命令、不影響平衡與同步格
// 式；暫停、重播、輸入框與對話框中不觸發。
let infantryCycleGame:unknown=null,lastInfantryCycleId=0
function ownInfantry(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='infantry'&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function infantryThreatened(unit:UnitState){
  return game!.units.some(other=>other.hp>0&&other.type==='archer'&&!game!.isAlly(playerTeam,other.team)&&game!.isVisible(playerTeam,other)&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function infantryStatusText(unit:UnitState){
  if(unit.targetId!==null&&unit.targetId!==undefined){
    const foe=game!.units.find(other=>other.id===unit.targetId&&other.hp>0)
    if(foe)return foe.type==='cavalry'?`正接戰敵方騎兵（剋制 1.25 倍）`:`正攻擊敵方${UNIT_NAMES[foe.type]}${foe.type==='archer'?'（弓箭兵剋步兵，貼近或拉開）':''}`
    const building=game!.buildings.find(other=>other.id===unit.targetId&&other.hp>0)
    if(building)return `正攻擊敵方${BUILDING_NAMES[building.type]}`
  }
  if(unit.patrol||unit.behavior==='patrol')return '巡邏中'
  if(unit.guardPoint||unit.behavior==='defense')return '守衛中'
  return unit.target?'移動中（射程 24，貼近後自動接戰）':'待命（射程 24）'
}
function infantryNoneText(){
  const barracks=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.infantry.home)
  if(!barracks.length)return `目前沒有步兵，也沒有${BUILDING_NAMES[UNIT.infantry.home]}：先建造${BUILDING_NAMES[UNIT.infantry.home]}生產步兵；Alt+I 逐一巡覽步兵`
  const queued=barracks.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='infantry').length,0)
  return queued?`步兵生產中（佇列 ${queued} 名），完成後按 Alt+I 巡覽`:`目前沒有步兵：選取${BUILDING_NAMES[UNIT.infantry.home]}生產，擋騎兵、護衛弓箭兵；Alt+I 逐一巡覽步兵`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyI'&&event.code!=='KeyS')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==infantryCycleGame){infantryCycleGame=game;lastInfantryCycleId=0}
  const infantry=ownInfantry()
  if(!infantry.length){toast(infantryNoneText());return}
  const ranked=[...infantry].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyS'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.infantry.home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='infantry').length,0)
    const fighting=infantry.filter(unit=>unit.targetId!==null&&unit.targetId!==undefined&&game!.units.some(foe=>foe.id===unit.targetId&&foe.hp>0&&foe.type==='cavalry')).length
    const threatened=infantry.filter(unit=>infantryThreatened(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`步兵總覽：步兵 ${infantry.length} 名${queued?`（生產佇列 ${queued} 名）`:''}，接戰敵方騎兵 ${fighting} 名，附近有可見敵方弓箭兵 ${threatened} 名${threatened?'（弓箭兵剋步兵，考慮貼近、拉開或派騎兵突襲）':''}，受損 ${damaged.length} 名${damaged.length?`，最弱一名耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}。按 Alt+I 逐一檢查步兵，Shift+Alt+S 一次選取全部步兵`)
    updateHud()
    return
  }
  if(event.code==='KeyS'){
    game.selected=new Set(infantry.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${infantry.length} 名步兵，鏡頭移到最弱一名（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${infantryStatusText(ranked[0])}）；右鍵集體護衛弓箭兵／野戰炮、擋騎兵或撤退`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastInfantryCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastInfantryCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`步兵巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${infantryStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${infantryThreatened(next)?'，附近有可見敵方弓箭兵（剋步兵），考慮貼近、拉開或派騎兵突襲':''}${ratio<=0.3?'，快被摧毀了，考慮撤退治療或派增援':''}；Alt+I 下一名、Shift+Alt+I 上一名，Alt+S 看步兵總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('步兵巡覽')){
  pauseHelp.textContent+='步兵巡覽：按 Alt+I 依耐久由低到高逐一跳到步兵（Shift+Alt+I 往回，提示接戰狀態與附近可見敵方弓箭兵威脅），Alt+S 看步兵總覽（名數、接戰騎兵／受弓箭兵威脅／受損各幾名）；Shift+Alt+S 一次選取全部步兵集體護衛或撤退。'
}

// 第 55 輪：拓荒者巡覽與拓荒者總覽（不新增按鈕）
// 拓荒者耐久只有 65、幾乎沒有戰鬥力，是經濟與建造的命脈，
// 但閒置巡覽（.）只找得到閒置者、採集巡覽（Y）只看採集點，
// 哪名在建造／修理／拆除、哪名受損、哪名被敵軍逼近，原本
// 要逐一選取才看得到。Alt+字母已用滿大半，借用 Alt+W／O
// （Worker 拓荒者／Overview 總覽）：按 Alt+W 依耐久比例由
// 低到高逐一跳到拓荒者（Shift+Alt+W 往回），選取並移動鏡
// 頭，提示工作狀態與附近可見敵軍威脅（只看 isVisible 敵
// 人，不洩漏迷霧）；Alt+O 拓荒者總覽（名數、生產佇列、
// 採集／建造修理／閒置／避難登船／受威脅／受損各幾名）；
// Shift+Alt+O 一次選取全部可下令拓荒者，方便集體撤退或改
// 派。全部是本機選取與鏡頭狀態，不下命令、不影響平衡與同
// 步格式；暫停、重播、輸入框與對話框中不觸發。
let workerCycleGame:unknown=null,lastWorkerCycleId=0
function ownWorkers(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='worker'&&!unit.healer&&unit.embarkedOn===null&&unit.shelteredIn===undefined)
}
function workerThreatened(unit:UnitState){
  return game!.units.some(other=>other.hp>0&&other.type!=='worker'&&other.type!=='priest'&&!other.healer&&!game!.isAlly(playerTeam,other.team)&&game!.isVisible(playerTeam,other)&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function workerStatusText(unit:UnitState){
  if(unit.buildingId!==undefined){
    const building=game!.buildings.find(other=>other.id===unit.buildingId&&other.hp>0)
    if(building)return `正在建造${BUILDING_NAMES[building.type]}（進度 ${Math.round(Math.min(1,building.progress)*100)}%）`
  }
  if(unit.repairBuildingId!==undefined){
    const building=game!.buildings.find(other=>other.id===unit.repairBuildingId&&other.hp>0)
    if(building)return `正在修理${BUILDING_NAMES[building.type]}`
  }
  if(unit.demolishTarget)return '拆除作業中'
  if(unit.harvestId!==null){
    const node=game!.nodes.find(item=>item.id===unit.harvestId)
    if(node)return `採集${RESOURCE_NAMES[node.type]}中${unit.carrying>0?`，攜帶 ${Math.floor(unit.carrying)} 運送中`:''}`
  }
  if(unit.carrying>0&&unit.carryResource)return `運送${RESOURCE_NAMES[unit.carryResource]} ${Math.floor(unit.carrying)} 回存放點`
  if(unit.boardTargetId!==null)return '前往登船中'
  return unit.target?'移動中':'閒置（按 . 可只巡覽閒置者）'
}
function workerNoneText(){
  const hqs=game!.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.worker.home)
  const sheltered=game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='worker'&&!unit.healer&&(unit.embarkedOn!==null||unit.shelteredIn!==undefined)).length
  if(sheltered)return `拓荒者都在防空洞或運輸船上（共 ${sheltered} 名），先撤出或卸載再下令；Alt+W 逐一巡覽拓荒者`
  if(!hqs.length)return `目前沒有拓荒者，也沒有${BUILDING_NAMES[UNIT.worker.home]}：先重建${BUILDING_NAMES[UNIT.worker.home]}生產拓荒者；Alt+W 逐一巡覽拓荒者`
  const queued=hqs.reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='worker').length,0)
  return queued?`拓荒者生產中（佇列 ${queued} 名），完成後按 Alt+W 巡覽`:`目前沒有拓荒者：選取${BUILDING_NAMES[UNIT.worker.home]}生產，採集與建造都靠他們；Alt+W 逐一巡覽拓荒者`
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyW'&&event.code!=='KeyO')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==workerCycleGame){workerCycleGame=game;lastWorkerCycleId=0}
  const workers=ownWorkers()
  if(!workers.length){toast(workerNoneText());return}
  const ranked=[...workers].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyO'&&!event.shiftKey){
    const queued=game.buildings.filter(building=>building.team===playerTeam&&building.hp>0&&building.type===UNIT.worker.home).reduce((sum,building)=>sum+building.queue.filter(item=>item.type==='worker').length,0)
    const gathering=workers.filter(unit=>unit.harvestId!==null).length
    const building=workers.filter(unit=>unit.buildingId!==undefined||unit.repairBuildingId!==undefined||unit.demolishTarget).length
    const idle=workers.filter(unit=>unit.target===null&&unit.targetId===null&&unit.harvestId===null&&unit.buildingId===undefined&&unit.repairBuildingId===undefined&&!unit.demolishTarget&&unit.carrying<=0&&unit.boardTargetId===null).length
    const sheltered=game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type==='worker'&&!unit.healer&&(unit.embarkedOn!==null||unit.shelteredIn!==undefined)).length
    const threatened=workers.filter(unit=>workerThreatened(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`拓荒者總覽：拓荒者 ${workers.length} 名${queued?`（生產佇列 ${queued} 名）`:''}，採集 ${gathering} 名，建造／修理／拆除 ${building} 名，閒置 ${idle} 名${sheltered?`，避難或登船 ${sheltered} 名`:''}，附近有可見敵軍 ${threatened} 名${threatened?'（拓荒者幾乎沒有戰鬥力，考慮撤退或派兵護衛）':''}，受損 ${damaged.length} 名${damaged.length?`，最弱一名耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}。按 Alt+W 逐一檢查拓荒者，Shift+Alt+O 一次選取全部拓荒者`)
    updateHud()
    return
  }
  if(event.code==='KeyO'){
    game.selected=new Set(workers.map(unit=>unit.id))
    renderer.center(ranked[0].x,ranked[0].y)
    toast(`已選取全部 ${workers.length} 名拓荒者，鏡頭移到最弱一名（耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%，${workerStatusText(ranked[0])}）；右鍵集體撤退、改派採集或建造，避開敵軍`)
    updateHud()
    return
  }
  const current=ranked.findIndex(unit=>unit.id===lastWorkerCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastWorkerCycleId=next.id
  game.selected=new Set([next.id])
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`拓荒者巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${workerStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${workerThreatened(next)?'，附近有可見敵軍（拓荒者幾乎沒有戰鬥力），考慮撤退或派兵護衛':''}${ratio<=0.3?'，快被摧毀了，考慮撤回教堂旁治療':''}；Alt+W 下一名、Shift+Alt+W 上一名，Alt+O 看拓荒者總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('拓荒者巡覽')){
  pauseHelp.textContent+='拓荒者巡覽：按 Alt+W 依耐久由低到高逐一跳到拓荒者（Shift+Alt+W 往回，提示採集／建造／修理／閒置狀態與附近可見敵軍威脅），Alt+O 看拓荒者總覽（名數、採集／建造／閒置／避難／受威脅各幾名）；Shift+Alt+O 一次選取全部拓荒者集體撤退或改派。'
}


// 第 56 輪：神父巡覽與神父總覽（不新增按鈕）
// 神父由教堂在傷兵進入 230 範圍時自動派出、不能選取也不能
// 下令，治療總覽（Alt+/）也只數得出幾名在治療；哪名神父
// 正在治誰、還要多久治滿、哪名神父自己受損或被敵軍逼近，
// 原本無處查看。借用 Alt+P／T（Priest 神父／Treatment 治
// 療）：按 Alt+P 依耐久比例由低到高逐一跳到神父（Shift+
// Alt+P 往回，只移動鏡頭、不選取），提示治療對象、預估治
// 滿秒數與附近可見敵軍威脅（只看 isVisible 敵人，不洩漏
// 迷霧）；Alt+T 神父總覽（教堂座數、神父名數、治療中／
// 趕往中、受威脅／受損各幾名、範圍內外傷兵）；Shift+Alt+T
// 直接跳到最危險的神父（受威脅優先、其次耐久最低），沒有
// 神父時改跳到範圍內傷兵最多的教堂。全部是本機鏡頭狀態，
// 不下命令、不影響平衡與同步格式；暫停、重播、輸入框與對
// 話框中不觸發。
let priestCycleGame:unknown=null,lastPriestCycleId=0
function ownPriests(){
  return game!.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&(unit.type==='priest'||unit.healer))
}
function priestPatient(unit:UnitState){
  return game!.units.find(other=>other.id===unit.healingTargetId&&other.team===playerTeam&&other.hp>0)
}
function priestThreatened(unit:UnitState){
  return game!.units.some(other=>other.hp>0&&other.type!=='worker'&&other.type!=='priest'&&!other.healer&&!game!.isAlly(playerTeam,other.team)&&game!.isVisible(playerTeam,other)&&other.embarkedOn===null&&other.shelteredIn===undefined&&Math.hypot(other.x-unit.x,other.y-unit.y)<=260)
}
function priestStatusText(unit:UnitState){
  const patient=priestPatient(unit)
  if(!patient)return '治療對象已離開，教堂即將收回這名神父'
  const patientRatio=Math.round(patient.hp/patient.maxHp*100)
  if(Math.hypot(patient.x-unit.x,patient.y-unit.y)>34)return `正趕往治療${UNIT_NAMES[patient.type]}（耐久 ${patientRatio}%）`
  return `正在治療${UNIT_NAMES[patient.type]}（耐久 ${patientRatio}%，約再 ${Math.max(1,Math.ceil((patient.maxHp-patient.hp)/22))} 秒治滿）`
}
function priestNoneText(){
  const churches=ownChurches()
  if(!churches.length)return '目前沒有神父，也沒有教堂：選拓荒者建造教堂，傷兵撤到教堂旁 230 範圍內，教堂就會自動派出神父治療；Alt+P 逐一巡覽神父'
  const wounded=ownWoundedLand()
  const inRange=wounded.filter(unit=>{const distance=nearestChurchDistance(unit,churches);return distance!==null&&distance<=230&&!game!.isInFallout(unit)})
  if(inRange.length)return `教堂旁有 ${inRange.length} 名傷兵，教堂即將派出神父；Alt+P 逐一巡覽神父`
  if(wounded.length)return `目前沒有神父：傷兵 ${wounded.length} 名都在教堂治療範圍外（或在焦土內），按 Alt+. 逐一檢查、撤回教堂旁 230 範圍內，教堂就會派出神父；Alt+P 逐一巡覽神父`
  return '目前沒有神父：沒有傷兵需要治療時教堂不會派出神父，傷兵撤到教堂旁就會自動治療；Alt+P 逐一巡覽神父'
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyP'&&event.code!=='KeyT')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==priestCycleGame){priestCycleGame=game;lastPriestCycleId=0}
  const priests=ownPriests()
  const ranked=[...priests].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)
  if(event.code==='KeyT'&&!event.shiftKey){
    if(!priests.length){toast(priestNoneText());return}
    const churches=ownChurches()
    const wounded=ownWoundedLand()
    const inRange=wounded.filter(unit=>{const distance=nearestChurchDistance(unit,churches);return distance!==null&&distance<=230})
    const healing=priests.filter(unit=>{const patient=priestPatient(unit);return patient&&Math.hypot(patient.x-unit.x,patient.y-unit.y)<=34}).length
    const threatened=priests.filter(unit=>priestThreatened(unit)).length
    const damaged=ranked.filter(unit=>unit.hp<unit.maxHp)
    toast(`神父總覽：教堂 ${churches.length} 座，神父 ${priests.length} 名（治療中 ${healing} 名，趕往傷兵 ${priests.length-healing} 名），附近有可見敵軍 ${threatened} 名${threatened?'（神父沒有戰鬥力，派兵護衛教堂一帶）':''}，受損 ${damaged.length} 名${damaged.length?`，最弱一名耐久 ${Math.round(ranked[0].hp/ranked[0].maxHp*100)}%`:'，全部完好'}；陸上傷兵 ${wounded.length} 名（教堂範圍內 ${inRange.length} 名、範圍外 ${wounded.length-inRange.length} 名）。按 Alt+P 逐一檢查神父，Shift+Alt+T 跳到最危險的神父`)
    updateHud()
    return
  }
  if(event.code==='KeyT'){
    if(priests.length){
      const endangered=[...priests].sort((a,b)=>Number(priestThreatened(b))-Number(priestThreatened(a))||a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
      lastPriestCycleId=endangered.id
      renderer.center(endangered.x,endangered.y)
      toast(`最危險的神父：${priestStatusText(endangered)}，耐久 ${Math.ceil(endangered.hp)}／${endangered.maxHp}（${Math.round(endangered.hp/endangered.maxHp*100)}%）${priestThreatened(endangered)?'，附近有可見敵軍，派兵護衛教堂一帶；神父陣亡後教堂會再派一名，但治療會中斷':''}；Alt+P 逐一巡覽神父`)
      updateHud()
      return
    }
    const churches=ownChurches()
    if(churches.length){
      const wounded=ownWoundedLand()
      const busiest=[...churches].sort((a,b)=>wounded.filter(unit=>Math.hypot(unit.x-b.x,unit.y-b.y)<=230).length-wounded.filter(unit=>Math.hypot(unit.x-a.x,unit.y-a.y)<=230).length||a.id-b.id)[0]
      const nearby=wounded.filter(unit=>Math.hypot(unit.x-busiest.x,unit.y-busiest.y)<=230).length
      renderer.center(busiest.x,busiest.y)
      toast(`目前沒有神父，鏡頭移到教堂（治療範圍內傷兵 ${nearby} 名）：${nearby?'教堂即將派出神父':'傷兵撤到這座教堂旁 230 範圍內，教堂就會自動派出神父'}；Alt+P 逐一巡覽神父`)
      updateHud()
      return
    }
    toast(priestNoneText())
    return
  }
  if(!priests.length){toast(priestNoneText());return}
  const current=ranked.findIndex(unit=>unit.id===lastPriestCycleId)
  const next=ranked[(current+(event.shiftKey?-1:1)+ranked.length)%ranked.length]
  lastPriestCycleId=next.id
  renderer.center(next.x,next.y)
  const ratio=next.hp/next.maxHp
  toast(`神父巡覽 ${ranked.indexOf(next)+1}／${ranked.length}：${priestStatusText(next)}，耐久 ${Math.ceil(next.hp)}／${next.maxHp}（${Math.round(ratio*100)}%）${priestThreatened(next)?'，附近有可見敵軍（神父沒有戰鬥力），派兵護衛教堂一帶':''}${ratio<=0.3?'，快陣亡了，治療會中斷，教堂之後會再派一名':''}；Alt+P 下一名、Shift+Alt+P 上一名，Alt+T 看神父總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('神父巡覽')){
  pauseHelp.textContent+='神父巡覽：按 Alt+P 依耐久由低到高逐一跳到神父（Shift+Alt+P 往回，只移動鏡頭，提示治療對象、預估治滿秒數與附近可見敵軍威脅），Alt+T 看神父總覽（教堂座數、治療中／趕往中／受威脅各幾名、範圍內外傷兵）；Shift+Alt+T 跳到最危險的神父，沒有神父時跳到教堂。'
}
// 第 57 輪：編隊巡覽與編隊總覽（不新增按鈕）
// 編隊 1～4 設定後，原本只能逐一按數字呼叫才知道每隊剩幾名、
// 由哪些兵種組成、平均耐久多少，也不知道有多少作戰單位還沒
// 編進任何一隊（容易被遺忘在戰場角落）。U 是經濟總覽、X 是
// 航空巡覽，兩者都不用 Alt，借用 Alt+U／X：按 Alt+U 依編隊
// 編號逐一選取並跳到該編隊（Shift+Alt+U 往回），提示兵種組成、
// 平均耐久、受損與登船／避難人數；Alt+X 看編隊總覽（四隊各
// 幾名與平均耐久、未編隊作戰單位幾名、重複編入多隊幾名）；
// Shift+Alt+X 一次選取全部未編隊作戰單位，方便補編或集體調動。
// 名單每次按鍵重新計算，陣亡成員自動剔除、全滅編隊自動清除，
// 新戰局巡覽位置自動重置。全部是本機選取與鏡頭狀態，不下命令、
// 不影響平衡與同步格式；暫停、重播、輸入框與對話框中不觸發。
let groupCycleGame:unknown=null,lastGroupCycleKey=''
function controlGroupMembers(){
  if(!game)return[] as Array<{key:string,members:UnitState[]}>
  const entries:Array<{key:string,members:UnitState[]}>=[]
  for(const key of ['1','2','3','4']){
    const ids=groups[key]??[]
    const members=game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&ids.includes(unit.id))
    if(ids.length&&!members.length)delete groups[key]
    else if(members.length)groups[key]=members.map(unit=>unit.id)
    entries.push({key,members})
  }
  return entries
}
function groupCompositionText(members:UnitState[]){
  const counts=new Map<string,number>()
  for(const unit of members)counts.set(UNIT_NAMES[unit.type],(counts.get(UNIT_NAMES[unit.type])??0)+1)
  const sorted=[...counts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))
  return sorted.slice(0,4).map(([name,count])=>`${name}×${count}`).join('、')+(sorted.length>4?' 等':'')
}
function groupAverageHp(members:UnitState[]){
  return members.length?Math.round(members.reduce((sum,unit)=>sum+unit.hp/unit.maxHp,0)/members.length*100):0
}
function ungroupedCombatUnits(){
  if(!game)return[] as UnitState[]
  const grouped=new Set(Object.values(groups).flat())
  return game.units.filter(unit=>unit.team===playerTeam&&unit.hp>0&&unit.type!=='worker'&&unit.type!=='transport'&&unit.type!=='priest'&&!grouped.has(unit.id))
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyU'&&event.code!=='KeyX')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  if(game!==groupCycleGame){groupCycleGame=game;lastGroupCycleKey=''}
  const entries=controlGroupMembers()
  const active=entries.filter(entry=>entry.members.length)
  const ungrouped=ungroupedCombatUnits()
  if(event.code==='KeyX'&&!event.shiftKey){
    const membership=new Map<number,number>()
    for(const entry of active)for(const unit of entry.members)membership.set(unit.id,(membership.get(unit.id)??0)+1)
    const overlapped=[...membership.values()].filter(count=>count>1).length
    const summary=entries.map(entry=>entry.members.length?`編隊 ${entry.key}：${entry.members.length} 名（${groupCompositionText(entry.members)}，平均耐久 ${groupAverageHp(entry.members)}%）`:`編隊 ${entry.key} 未設定`).join('；')
    toast(`編隊總覽：${summary}；未編隊作戰單位 ${ungrouped.length} 名${ungrouped.length?'（Shift+Alt+X 一次選取，Ctrl／⌘+1～4 補編）':''}${overlapped?`；有 ${overlapped} 名同時編在多隊，呼叫任一隊都會一起動`:''}。按 Alt+U 逐一檢查編隊`)
    updateHud()
    return
  }
  if(event.code==='KeyX'){
    if(!ungrouped.length){toast(active.length?'作戰單位都已編入編隊，沒有未編隊的；Alt+X 看編隊總覽，Alt+U 逐一檢查':'目前沒有未編隊作戰單位，也還沒設定任何編隊；先框選部隊，再按 Ctrl／⌘+1～4 設定編隊');return}
    const weakest=[...ungrouped].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]
    game.selected=new Set(ungrouped.map(unit=>unit.id))
    renderer.center(weakest.x,weakest.y)
    toast(`已選取全部 ${ungrouped.length} 名未編隊作戰單位（${groupCompositionText(ungrouped)}，平均耐久 ${groupAverageHp(ungrouped)}%），鏡頭移到最弱的${UNIT_NAMES[weakest.type]}（耐久 ${Math.round(weakest.hp/weakest.maxHp*100)}%）：按 Ctrl／⌘+1～4 把他們補編成一隊，或右鍵集體調動`)
    updateHud()
    return
  }
  if(!active.length){
    toast(ungrouped.length?`還沒設定任何編隊：目前有 ${ungrouped.length} 名作戰單位，框選部隊後按 Ctrl／⌘+1～4 設定，之後 Alt+U 逐一巡覽、Alt+X 看編隊總覽`:'還沒設定任何編隊，也沒有作戰單位可編；生產部隊後框選，再按 Ctrl／⌘+1～4 設定編隊')
    return
  }
  const current=active.findIndex(entry=>entry.key===lastGroupCycleKey)
  const next=active[(current+(event.shiftKey?-1:1)+active.length)%active.length]
  lastGroupCycleKey=next.key
  game.selected=new Set(next.members.map(unit=>unit.id))
  const onField=next.members.filter(unit=>unit.embarkedOn===null&&unit.shelteredIn===undefined)
  const focus=onField.length?onField:next.members
  renderer.center(focus.reduce((sum,unit)=>sum+unit.x,0)/focus.length,focus.reduce((sum,unit)=>sum+unit.y,0)/focus.length)
  const damaged=next.members.filter(unit=>unit.hp<unit.maxHp).length
  const away=next.members.length-onField.length
  const average=groupAverageHp(next.members)
  toast(`編隊巡覽 ${active.indexOf(next)+1}／${active.length}：編隊 ${next.key} 共 ${next.members.length} 名（${groupCompositionText(next.members)}），平均耐久 ${average}%${damaged?`，受損 ${damaged} 名`:''}${away?`，其中 ${away} 名登船或避難中、暫時不能下令`:''}${average<=30?'，整隊快打光了，考慮撤退治療或補兵後 Shift+'+next.key+' 加入':''}；Alt+U 下一隊、Shift+Alt+U 上一隊，Alt+X 看編隊總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('編隊巡覽')){
  pauseHelp.textContent+='編隊巡覽：按 Alt+U 依編號逐一選取並跳到編隊 1～4（Shift+Alt+U 往回，提示兵種組成、平均耐久與登船／避難人數），Alt+X 看編隊總覽（四隊各幾名、未編隊作戰單位與重複編入多隊各幾名）；Shift+Alt+X 一次選取全部未編隊作戰單位，方便補編或集體調動。'
}

// 第 58 輪：資源建築巡覽與資源建築總覽（不新增按鈕）
// 農田、植樹場、礦坑、石礦完工後會在原地產生會慢慢再生的
// 資源點，但原本沒有辦法逐一檢查哪一座的資源點快被採完、
// 哪一座沒人採集白白再生到滿、哪一座受損快被摧毀（建築
// 被摧毀後資源點就停止再生）；採集巡覽（Y）只看正在被採集
// 的資源點，沒人採的資源建築反而看不到。Y 是採集巡覽、
// ` 是鏡頭書籤切換，兩者都不用 Alt，借用 Alt+Y／Alt+`：
// 按 Alt+Y 依資源點存量比例由低到高逐一選取並跳到資源建築
// （Shift+Alt+Y 往回），提示存量、再生速度、採集人數與耐久；
// Alt+` 看資源建築總覽（各幾座、沒人採集／快採完／受損／
// 施工中各幾座、每秒再生總量）；Shift+Alt+` 一次選取全部
// 閒置拓荒者並跳到最需要人手的資源建築，方便右鍵派去採集。
// 名單每次按鍵重新計算，被摧毀自動校正，新戰局巡覽位置自動
// 重置。全部是本機選取與鏡頭狀態，不下命令、不影響平衡與
// 同步格式；暫停、重播、輸入框與對話框中不觸發。
const RESOURCE_BUILDING_RESOURCE:Partial<Record<BuildingType,Resource>>={farm:'food',plantation:'wood',mine:'metal',quarry:'stone'}
let resourceBuildingCycleGame:unknown=null,lastResourceBuildingCycleId=-1
function resourceBuildingEntries(){
  if(!game)return[] as Array<{building:BuildingState,resource:Resource,node:{id:number,amount:number,maxAmount:number,regrowthRate?:number}|undefined,gatherers:number,fill:number}>
  const entries=[]
  for(const building of game.buildings){
    const resource=RESOURCE_BUILDING_RESOURCE[building.type]
    if(!resource||building.team!==playerTeam||building.hp<=0)continue
    const node=game.nodes.find(candidate=>candidate.sourceBuildingId===building.id)
    const gatherers=node?game.units.filter(unit=>unit.team===playerTeam&&unit.type==='worker'&&unit.hp>0&&unit.harvestId===node.id).length:0
    entries.push({building,resource,node,gatherers,fill:node&&node.maxAmount>0?node.amount/node.maxAmount:0})
  }
  return entries.sort((a,b)=>(a.building.progress<1?2:a.fill)-(b.building.progress<1?2:b.fill)||a.building.hp/a.building.maxHp-b.building.hp/b.building.maxHp||a.building.id-b.building.id)
}
window.addEventListener('keydown',event=>{
  if(event.code!=='KeyY'&&event.code!=='Backquote')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  event.preventDefault()
  if(game!==resourceBuildingCycleGame){resourceBuildingCycleGame=game;lastResourceBuildingCycleId=-1}
  const entries=resourceBuildingEntries()
  if(!entries.length){
    const era=game.era[playerTeam]
    toast(era<1?'還沒有資源建築：先蓋農田（食物）、礦坑（金屬，須在金屬礦脈附近）或石礦（石材，須在石堆附近），完工後 Alt+Y 逐一巡覽、Alt+` 看資源建築總覽':'還沒有資源建築：蓋農田（食物）、植樹場（木材）、礦坑（金屬，須在金屬礦脈附近）或石礦（石材，須在石堆附近），完工後 Alt+Y 逐一巡覽、Alt+` 看資源建築總覽')
    return
  }
  if(event.code==='Backquote'&&!event.shiftKey){
    const counts=new Map<string,number>()
    for(const entry of entries)counts.set(BUILDING_NAMES[entry.building.type],(counts.get(BUILDING_NAMES[entry.building.type])??0)+1)
    const complete=entries.filter(entry=>entry.building.progress>=1)
    const idle=complete.filter(entry=>!entry.gatherers&&entry.fill>0.05).length
    const depleted=complete.filter(entry=>entry.fill<=0.2).length
    const damaged=entries.filter(entry=>entry.building.hp<entry.building.maxHp).length
    const building=entries.length-complete.length
    const regrowth=new Map<Resource,number>()
    for(const entry of complete)if(entry.node?.regrowthRate)regrowth.set(entry.resource,(regrowth.get(entry.resource)??0)+entry.node.regrowthRate)
    const regrowthText=[...regrowth.entries()].map(([resource,rate])=>`${RESOURCE_NAMES[resource]}約 ${Math.round(rate*10)/10}／秒`).join('、')
    toast(`資源建築總覽：${[...counts.entries()].map(([name,count])=>`${name}×${count}`).join('、')}；沒人採集 ${idle} 座、快採完 ${depleted} 座、受損 ${damaged} 座${building?`、施工中 ${building} 座`:''}${regrowthText?`；再生速度 ${regrowthText}`:''}。按 Alt+Y 逐一檢查${idle?'，Shift+Alt+` 選取閒置拓荒者派去採集':''}`)
    updateHud()
    return
  }
  if(event.code==='Backquote'){
    const needy=entries.filter(entry=>entry.building.progress>=1&&!entry.gatherers&&entry.fill>0.05)
    if(!needy.length){toast('資源建築都有人在採集（或存量太低先等再生），不用另外派人；Alt+` 看資源建築總覽，Alt+Y 逐一檢查');return}
    const idleWorkers=game.units.filter(unit=>unit.team===playerTeam&&unit.type==='worker'&&unit.hp>0&&!unit.healer&&unit.embarkedOn===null&&unit.boardTargetId===null&&unit.target===null&&unit.targetId===null&&unit.harvestId===null&&unit.buildingId===undefined&&unit.shelteredIn===undefined&&unit.healingTargetId===undefined&&unit.repairBuildingId===undefined&&!unit.demolishTarget)
    const focus=needy[0]
    if(!idleWorkers.length){
      game.selected=new Set([focus.building.id])
      renderer.center(focus.building.x,focus.building.y)
      toast(`有 ${needy.length} 座資源建築沒人採集，但目前沒有閒置拓荒者；鏡頭已跳到${BUILDING_NAMES[focus.building.type]}（${RESOURCE_NAMES[focus.resource]}存量 ${Math.round(focus.fill*100)}%），從其他工作調人或在主城多生產拓荒者`)
      updateHud()
      return
    }
    game.selected=new Set(idleWorkers.map(unit=>unit.id))
    renderer.center(focus.building.x,focus.building.y)
    toast(`已選取全部 ${idleWorkers.length} 名閒置拓荒者，鏡頭跳到沒人採集的${BUILDING_NAMES[focus.building.type]}（${RESOURCE_NAMES[focus.resource]}存量 ${Math.round(focus.fill*100)}%${needy.length>1?`，另外還有 ${needy.length-1} 座也沒人採集`:''}）：右鍵點資源點派他們去採集`)
    updateHud()
    return
  }
  const current=entries.findIndex(entry=>entry.building.id===lastResourceBuildingCycleId)
  const next=entries[(current+(event.shiftKey?-1:1)+entries.length)%entries.length]
  lastResourceBuildingCycleId=next.building.id
  game.selected=new Set([next.building.id])
  renderer.center(next.building.x,next.building.y)
  const hpRatio=next.building.hp/next.building.maxHp
  const status=next.building.progress<1?`施工中 ${Math.floor(next.building.progress*100)}%，完工後開始再生${RESOURCE_NAMES[next.resource]}`
    :!next.node?`${RESOURCE_NAMES[next.resource]}資源點已不存在`
    :`${RESOURCE_NAMES[next.resource]}存量 ${Math.floor(next.node.amount)}／${next.node.maxAmount}（${Math.round(next.fill*100)}%），再生約 ${Math.round((next.node.regrowthRate??0)*10)/10}／秒，${next.gatherers?`${next.gatherers} 名拓荒者採集中`:'沒人採集'}`
  toast(`資源建築巡覽 ${entries.indexOf(next)+1}／${entries.length}：${BUILDING_NAMES[next.building.type]}，${status}，耐久 ${Math.ceil(next.building.hp)}／${next.building.maxHp}（${Math.round(hpRatio*100)}%）${next.building.progress>=1&&next.node&&!next.gatherers&&next.fill>0.05?'，再生到滿就浪費了，派拓荒者右鍵點資源點採集':''}${next.building.progress>=1&&next.node&&next.fill<=0.2?'，快採完了，考慮減派人手等再生或多蓋一座':''}${hpRatio<=0.3?'，快被摧毀了，被摧毀後資源點停止再生，派拓荒者修理':''}；Alt+Y 下一座、Shift+Alt+Y 上一座，Alt+\` 看資源建築總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('資源建築巡覽')){
  pauseHelp.textContent+='資源建築巡覽：按 Alt+Y 依資源點存量由低到高逐一選取並跳到農田／植樹場／礦坑／石礦（Shift+Alt+Y 往回，提示存量、再生速度與採集人數），Alt+` 看資源建築總覽（各幾座、沒人採集／快採完／受損各幾座、再生速度）；Shift+Alt+` 選取全部閒置拓荒者並跳到沒人採集的資源建築。'
}

// 第 59 輪：教堂巡覽與治療覆蓋總覽（不新增按鈕）
// 教堂完工後會在陸上傷兵進入 230 範圍時自動派出神父治療，
// 但哪座教堂附近傷兵最多、神父是否已派出、哪座教堂受損快
// 被摧毀（被摧毀後附近傷兵就沒人治療），原本只能逐一點擊
// 才知道；治療巡覽（Alt+.）看的是範圍外傷兵，神父巡覽
// （Alt+P）看的是已派出的神父，都分不出每座教堂的覆蓋
// 情形。' 是人口總覽、] 是全選據點，兩者都不用 Alt，借用
// Alt+'／Alt+]：按 Alt+' 依範圍內傷兵人數由多到少逐一選取
// 並跳到教堂（Shift+Alt+' 往回），提示傷兵人數、最弱傷兵、
// 神父是否已派出與教堂耐久；Alt+] 看治療覆蓋總覽（教堂
// 座數、施工中／受損／閒置各幾座、傷兵在範圍內外各幾名、
// 神父派出幾名）；Shift+Alt+] 跳到最危險的教堂（附近有可見
// 敵軍優先、其次耐久最低），方便派兵守衛或派拓荒者修理。
// 名單每次按鍵重新計算，被摧毀自動校正，新戰局巡覽位置自動
// 重置。全部是本機選取與鏡頭狀態，不下命令、不影響平衡與
// 同步格式；暫停、重播、輸入框與對話框中不觸發。
let churchCycleGame:unknown=null,lastChurchCycleId=-1
function churchEntries(){
  if(!game)return[] as Array<{church:BuildingState,wounded:UnitState[],priest:boolean,threat:boolean}>
  const wounded=ownWoundedLand().filter(unit=>!game!.isInFallout(unit))
  const entries=game.buildings
    .filter(building=>building.team===playerTeam&&building.type==='church'&&building.hp>0)
    .map(church=>({
      church,
      wounded:church.progress>=1?wounded.filter(unit=>Math.hypot(unit.x-church.x,unit.y-church.y)<=230):[],
      priest:game!.units.some(unit=>unit.team===playerTeam&&(unit.type==='priest'||unit.healer)&&unit.hp>0&&unit.targetId===church.id),
      threat:game!.units.some(unit=>unit.hp>0&&unit.type!=='worker'&&unit.type!=='priest'&&!unit.healer&&!game!.isAlly(playerTeam,unit.team)&&game!.isVisible(playerTeam,unit)&&unit.embarkedOn===null&&unit.shelteredIn===undefined&&Math.hypot(unit.x-church.x,unit.y-church.y)<=300)
    }))
  return entries.sort((a,b)=>(a.church.progress<1?1:0)-(b.church.progress<1?1:0)||b.wounded.length-a.wounded.length||a.church.hp/a.church.maxHp-b.church.hp/b.church.maxHp||a.church.id-b.church.id)
}
window.addEventListener('keydown',event=>{
  if(event.code!=='Quote'&&event.code!=='BracketRight')return
  if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat)return
  if(!game||!started||paused||replayMode||battleHolding)return
  const target=event.target
  if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement||target instanceof HTMLSelectElement||(target instanceof HTMLElement&&target.isContentEditable))return
  if(managedDialogs.some(dialog=>!dialog.classList.contains('hidden')))return
  event.preventDefault()
  if(game!==churchCycleGame){churchCycleGame=game;lastChurchCycleId=-1}
  const entries=churchEntries()
  if(!entries.length){
    const wounded=ownWoundedLand().length
    toast(`還沒有教堂：選拓荒者在建造分頁建造教堂（木材 190、石材 140），完工後陸上傷兵進入 230 範圍就會自動派出神父治療${wounded?`；目前有 ${wounded} 名陸上傷兵沒人治療`:''}。蓋好後 Alt+' 逐一巡覽、Alt+] 看治療覆蓋總覽`)
    return
  }
  if(event.code==='BracketRight'&&!event.shiftKey){
    const complete=entries.filter(entry=>entry.church.progress>=1)
    const building=entries.length-complete.length
    const damaged=entries.filter(entry=>entry.church.hp<entry.church.maxHp).length
    const idle=complete.filter(entry=>!entry.wounded.length).length
    const priests=entries.filter(entry=>entry.priest).length
    const wounded=ownWoundedLand().filter(unit=>!game!.isInFallout(unit))
    const covered=wounded.filter(unit=>complete.some(entry=>Math.hypot(unit.x-entry.church.x,unit.y-entry.church.y)<=230)).length
    toast(`治療覆蓋總覽：教堂 ${complete.length} 座${building?`（另有 ${building} 座施工中）`:''}，受損 ${damaged} 座、附近沒有傷兵的閒置教堂 ${idle} 座、神父已派出 ${priests} 名；陸上傷兵 ${wounded.length} 名，治療範圍內 ${covered} 名、範圍外 ${wounded.length-covered} 名${wounded.length-covered?'（Alt+. 逐一檢查範圍外傷兵，右鍵撤回教堂旁）':''}。按 Alt+' 逐一檢查教堂${entries.some(entry=>entry.threat)?'，有教堂附近出現可見敵軍，Shift+Alt+] 跳過去守衛':''}`)
    updateHud()
    return
  }
  if(event.code==='BracketRight'){
    const complete=entries.filter(entry=>entry.church.progress>=1)
    const pool=complete.length?complete:entries
    const focus=[...pool].sort((a,b)=>(b.threat?1:0)-(a.threat?1:0)||a.church.hp/a.church.maxHp-b.church.hp/b.church.maxHp||a.church.id-b.church.id)[0]
    lastChurchCycleId=focus.church.id
    game.selected=new Set([focus.church.id])
    renderer.center(focus.church.x,focus.church.y)
    const ratio=focus.church.hp/focus.church.maxHp
    toast(`最危險的教堂：耐久 ${Math.ceil(focus.church.hp)}／${focus.church.maxHp}（${Math.round(ratio*100)}%）${focus.church.progress<1?`，施工中 ${Math.floor(focus.church.progress*100)}%`:''}${focus.threat?'，附近有可見敵軍，派部隊守衛教堂一帶':'，附近沒有可見敵軍'}${focus.wounded.length?`，範圍內有 ${focus.wounded.length} 名傷兵靠它治療`:''}${ratio<=0.3?'，快被摧毀了，被摧毀後附近傷兵就沒人治療，派拓荒者修理':''}；Alt+' 逐一巡覽教堂，Alt+] 看治療覆蓋總覽`)
    updateHud()
    return
  }
  const current=entries.findIndex(entry=>entry.church.id===lastChurchCycleId)
  const next=entries[(current+(event.shiftKey?-1:1)+entries.length)%entries.length]
  lastChurchCycleId=next.church.id
  game.selected=new Set([next.church.id])
  renderer.center(next.church.x,next.church.y)
  const ratio=next.church.hp/next.church.maxHp
  const weakest=next.wounded.length?[...next.wounded].sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp||a.id-b.id)[0]:null
  const status=next.church.progress<1?`施工中 ${Math.floor(next.church.progress*100)}%，完工後陸上傷兵進入 230 範圍就會自動派出神父`
    :next.wounded.length?`治療範圍內有 ${next.wounded.length} 名傷兵，最弱的是${UNIT_NAMES[weakest!.type]}（耐久 ${Math.round(weakest!.hp/weakest!.maxHp*100)}%），${next.priest?'神父已派出治療中':'神父即將派出'}`
    :'治療範圍內沒有傷兵，閒置中'
  toast(`教堂巡覽 ${entries.indexOf(next)+1}／${entries.length}：${status}，教堂耐久 ${Math.ceil(next.church.hp)}／${next.church.maxHp}（${Math.round(ratio*100)}%）${next.threat?'，附近有可見敵軍，派部隊守衛':''}${ratio<=0.3?'，快被摧毀了，被摧毀後附近傷兵就沒人治療，派拓荒者修理':''}；Alt+' 下一座、Shift+Alt+' 上一座，Alt+] 看治療覆蓋總覽`)
  updateHud()
})
if(pauseHelp&&!pauseHelp.textContent?.includes('教堂巡覽')){
  pauseHelp.textContent+='教堂巡覽：按 Alt+\' 依治療範圍內傷兵人數由多到少逐一選取並跳到教堂（Shift+Alt+\' 往回，提示傷兵人數、神父是否已派出與教堂耐久），Alt+] 看治療覆蓋總覽（教堂座數、閒置／受損各幾座、傷兵在範圍內外各幾名）；Shift+Alt+] 跳到最危險的教堂。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('建築選取說明')){
  pauseHelp.textContent+='建築選取說明：選取建築時下方會顯示正確用途與即時狀態（民居人口上限、防空洞避難人數、教堂傷兵、資源建築存量與採集人數、能源產量、防禦塔射程內敵軍）；只有生產建築能右鍵設定集合點。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('單位選取說明')){
  pauseHelp.textContent+='單位選取說明：選取單位時下方會依兵種顯示正確用途（運輸船登船／卸載、神父與艦載機自動行動、防空砲車防空、艦艇與飛機定位），選取資訊還會列出相剋倍率、最怕的敵人與射程；耐久不超過三成會提醒撤退治療或返廠修復。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('指令卡說明')){
  pauseHelp.textContent+='指令卡說明：建造與訓練分頁每張卡都會先寫用途，再寫成本與建造／訓練時間，訓練卡還會寫佔多少人口；資源不足或尚未解鎖時，卡上會明說缺什麼。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('時代卡解鎖清單')){
  pauseHelp.textContent+='時代卡解鎖清單：時代分頁的升級卡會列出下一時代解鎖的建築、兵種與科技（需另研發科技的會註明）；研究卡可研發時會寫在哪座建築研究、需哪個時代；市場卡會寫目前存量、最多可換幾次與換 1 次後剩多少。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('佇列等待時間')){
  pauseHelp.textContent+='佇列等待時間：訓練分頁的取消卡會寫第幾項、約幾秒後完成與取消返還；訓練卡與選取生產建築時會寫佇列共幾名、組成與全部約幾秒完成；選取施工中建築或取消施工卡會寫施工百分比、施工拓荒者人數與約幾秒完工（停工或趕路中會明說）。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('即時戰況日誌')){
  pauseHelp.textContent+='即時戰況日誌：右下「即時戰況」保留最近 30 條操作提示、警報與聊天通知，每條都有對局時間，連續相同訊息會合併成一條並標示次數；按鈕上的數字是未讀條數，展開後從最新一條看起。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('存檔與重播資訊')){
  pauseHelp.textContent+='存檔與重播資訊：戰場選單的儲存／載入／下載／匯出按鈕停留時會顯示存檔內容（地圖、勢力、時代、對局時間、AI 難度）；覆蓋存檔、載入存檔、上傳或拖放存檔、播放重播前，確認訊息也會寫明存檔或重播內容與目前戰局，確認無誤再按確定，載入後鏡頭會回到自己主城。'
}

// 第 67 輪：開局選項說明。主畫面的地圖、單人戰局、AI 難度、
// 多人隊伍原本只有名稱，看不出差別（海峽和大陸差在哪、困難的
// AI 快多少、群島為什麼要先造運輸船），選錯要開戰才知道。
// 在每個選項下方（都在原本的摺疊區內，主畫面不變）加一行白話
// 說明，數字取自地圖定義與 AI 排程；摺疊標題也即時顯示目前
// 選擇。全部是本機顯示文字，不改平衡與同步格式。
{
  const openingHelpTexts:Record<string,Record<string,string>>={
    'map-choice':{
      strait:'海峽：陸地在上、海在下，海域較大，海戰與登陸重要，陸地較窄。',
      lowland:'大陸：陸地最寬廣，築城與陸軍推進空間多，海域較小。',
      isles:'群島：四座島嶼，陸軍要靠運輸船跨海，先蓋港口；木材較缺，市場可免研發用金屬／食物換木材。',
    },
    'match-size':{
      '2':'1v1：你對一家 AI，節奏單純，適合練習。',
      '4':'四方混戰：你加三家 AI，各自為戰，要防多個方向。',
    },
    'ai-difficulty':{
      easy:'容易：AI 約每 10 秒思考一次、升時代較慢，陸上總攻最早約 20 分鐘、海上出擊約 11 分鐘，適合新手。',
      standard:'標準：AI 約每 3 秒思考一次，陸上總攻最早約 12 分鐘（群島約 14 分鐘）、海上出擊約 6 分鐘。',
      hard:'困難：AI 約每秒思考一次、升時代較快、拓荒者與防禦更多，陸上總攻最早約 8 分鐘（群島約 13 分鐘）、海上出擊約 4 分鐘。',
    },
    'team-mode':{
      ffa:'自由混戰：每位玩家各自為戰，房間席位可自由選 2／4／6／8。',
      '2v2':'2v2 聯盟：4 席自動分兩隊，隊友共享視野，摧毀對方聯盟全部主城獲勝。',
      '3v3':'3v3 聯盟：6 席自動分兩隊，隊友共享視野，摧毀對方聯盟全部主城獲勝。',
      '4v4':'4v4 聯盟：8 席自動分兩隊，隊友共享視野，摧毀對方聯盟全部主城獲勝。',
    },
  }
  const openingHelpLabels:Record<string,string>={'map-choice':'戰場地圖','match-size':'單人戰局','ai-difficulty':'AI 難度','team-mode':'多人隊伍'}
  const refreshOpeningSummaries=()=>{
    const mapSelect=document.getElementById('map-choice') as HTMLSelectElement|null
    const mapSummaryEl=document.querySelector('#intro-map-settings summary')
    if(mapSelect&&mapSummaryEl)mapSummaryEl.textContent=`地圖：${mapSelect.selectedOptions[0]?.textContent??'海峽'}`
    const difficultySelect=document.getElementById('ai-difficulty') as HTMLSelectElement|null
    const teamSelect=document.getElementById('team-mode') as HTMLSelectElement|null
    const nuclearToggle=document.getElementById('nuclear-era-enabled') as HTMLInputElement|null
    const advancedSummaryEl=document.querySelector('#intro-advanced-settings summary')
    if(advancedSummaryEl)advancedSummaryEl.textContent=`多人／進階設定 · AI ${difficultySelect?.selectedOptions[0]?.textContent??'容易'} · ${teamSelect?.selectedOptions[0]?.textContent??'自由混戰'} · 核能時代：${nuclearToggle?.checked?'開啟':'關閉'}`
  }
  for(const [id,texts] of Object.entries(openingHelpTexts)){
    const select=document.getElementById(id) as HTMLSelectElement|null
    if(!select||document.getElementById(`${id}-help`))continue
    const help=document.createElement('small')
    help.id=`${id}-help`
    help.className='nuclear-era-help'
    const update=()=>{
      const text=texts[select.value]??''
      help.textContent=text
      select.title=text
      select.setAttribute('aria-label',`${openingHelpLabels[id]}：${select.selectedOptions[0]?.textContent??''}。${text}`)
      refreshOpeningSummaries()
    }
    select.setAttribute('aria-describedby',help.id)
    select.closest('label')?.after(help)
    select.addEventListener('change',update)
    update()
  }
  document.getElementById('nuclear-era-enabled')?.addEventListener('change',refreshOpeningSummaries)
  refreshOpeningSummaries()
  // 勢力按鈕補上完整說明（滑鼠停留與朗讀都看得到加成內容）。
  for(const button of Array.from(document.querySelectorAll<HTMLButtonElement>('#faction-options .faction-choice'))){
    const faction=FACTIONS[button.dataset.faction as Faction]
    if(!faction)continue
    button.title=`${faction.name}：${faction.slogan}`
    button.setAttribute('aria-label',`選擇勢力 ${faction.name}：${faction.slogan}`)
  }
}
if(pauseHelp&&!pauseHelp.textContent?.includes('開局選項說明')){
  pauseHelp.textContent+='開局選項說明：主畫面「選擇戰場地圖」與「多人／進階設定」摺疊區內，每個選項下方都有白話說明（地圖差別、AI 難度進攻時間、隊伍規則），摺疊標題會顯示目前選擇。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('公開邀請與風雲錄')){
  pauseHelp.textContent+='公開邀請與風雲錄：主畫面公開邀請清單快失效的排前面、剩餘分鐘會隨自動更新刷新，標題會寫目前幾場；「南海風雲錄」戰績會寫多久前、哪張地圖、幾方與對局長度，停留可看完整日期。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('房間席位名冊')){
  pauseHelp.textContent+='房間席位名冊：空席會寫「空席」與 AI 接手勢力，自己與房主有標示，延遲會寫順暢／普通／延遲偏高；房主踢人前會先確認，踢出後該玩家無法再加入同一房間。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('戰後結算資訊')){
  pauseHelp.textContent+='戰後結算資訊：結算畫面會寫明單人／多人／重播、地圖、幾方與核能規則，勝方聯盟成員（含勢力、你與 AI 標示），以及對局時間、我方時代、科技、人口、剩餘資源與雙方存活單位建築；「再戰一局」在多人時是提議再戰、須全員同意，單人時直接用目前設定再開一局。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('停戰提議資訊')){
  pauseHelp.textContent+='停戰提議資訊：停戰長度會寫成 30 秒／1 分鐘／2 分鐘／5 分鐘，提議提示與戰場選單會寫明提議者與勢力、誰已同意、還在等誰，以及約 30 秒無人回覆提議自動取消；同意／婉拒與提議停戰按鈕停留時有說明，停戰橫幅停留可看剩餘時間。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('實戰教學資訊')){
  pauseHelp.textContent+='實戰教學資訊：教學共 11 步，前 6 步是實作練習、完成目標才能下一步，後 5 步是參考說明並附重點；進度會寫之後還有幾步，上一步／下一步／結束教學按鈕停留時有說明。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('再戰提議資訊')){
  pauseHelp.textContent+='再戰提議資訊：多人結算後提議再戰，等待進度會寫明誰已同意、還在等誰，全員同意才開新局，約 30 秒無人回覆提議自動取消、可重新提議；提議進行中「再戰一局」按鈕會改寫目前狀態（撤回提議／等待回覆／已同意），同意／婉拒按鈕停留時有說明。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('載入畫面資訊')){
  pauseHelp.textContent+='載入畫面資訊：開局載入圖片時，進度會寫百分比與已載入張數；等待超過 5 秒會寫已等待秒數與單張圖片約 20 秒逾時規則；載入失敗會寫失敗張數，離線時會提醒先連上網路，再按「重新集結」重試。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('空襲警報資訊')){
  pauseHelp.textContent+='空襲警報資訊：空襲時上方橫幅會寫可見敵方轟炸機幾架、最近一架距哪裡多遠、防空洞已避難與還可收幾人、我方防空單位幾個與警報持續秒數；線上訪客也會看到橫幅，威脅消失約 5 秒後自動解除並提示可撤出避難人員。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('核彈警報資訊')){
  pauseHelp.textContent+='核彈警報資訊：核彈來襲時上方橫幅會寫共有幾架 B-2 核威脅與最急迫一架的倒數、爆心致命半徑內我方單位與建築各多少（主城在範圍內會特別提醒）、我方防空單位幾個；防空洞在致命半徑內擋不住核爆，請把單位移出半徑外。落點未公開的全圖警報會提醒先分散部隊。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('戰況欄資訊')){
  pauseHelp.textContent+='戰況欄資訊：下方戰況欄會寫目標與我方聯盟主城存活座數、自己主城耐久、目前看得到敵方主城幾座，自己作戰單位與拓荒者各多少（聯盟其他單位另外寫），目前看得到敵方作戰單位與拓荒者各多少；敵方時代依看得到的單位／建築推估至少到哪個時代，看不到時明說情報不足。敵方數字只算目前看得到的，迷霧中可能還有，房主與訪客看到的一致。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('資源欄資訊')){
  pauseHelp.textContent+='資源欄資訊：上方每種資源停留時會寫存量、採集拓荒者幾名、運送中多少（送回主城或前哨後入庫），沒人採集時明說存量不會自己增加；能源會寫風力發電站與核電廠每秒產量，進入現代時代前會提醒還不能採油。人口會寫現有、訓練佇列預留、還可再排多少與上限組成（基礎加民居加主城），快滿與已滿都含佇列計算。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('上方操作按鈕資訊')){
  pauseHelp.textContent+='上方操作按鈕資訊：上方「公開邀請」停留時會寫是否已上架、房間代碼、是否有人應邀與取消後果，並明說應戰是結束目前 AI 戰局重新開始公平 1 對 1、不是加入目前戰局；邀請尚未確認上架時按鈕會寫「取消公開邀請」，點下去是取消等待房間。「全螢幕」會寫目前是否全螢幕與離開方式，不支援時明說改用視窗最大化；「選單」會依單人、多人、教學或重播寫明裡面可做什麼，並同步選單開合狀態。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('指令分頁與行為按鈕資訊')){
  pauseHelp.textContent+='指令分頁與行為按鈕資訊：下方建造／訓練／時代／研究／市場分頁停留時會寫每個分頁裡有什麼、目前是哪個分頁、為什麼依選取內容有些分頁會消失（時代／研究／市場是全隊指令、永遠顯示），分頁上可用左右方向鍵與 Home／End 切換。攻擊／防禦／巡邏按鈕會寫選取部隊目前各有幾名是哪種狀態、是否混合，拆除按鈕會寫幾名單位可拆除、幾名正在拆除，停戰期間會提醒不能拆除；取消選取會寫清掉幾個選取、已下達的命令照常執行。'
}

if(pauseHelp&&!pauseHelp.textContent?.includes('房間準備與分享資訊')){
  pauseHelp.textContent+='房間準備與分享資訊：「準備開戰」停留時會寫目前幾人已準備、還在等誰、空席由 AI 接手，洽談中會寫接受邀請是重新開始公平 1 對 1、不是加入房主目前的 AI 戰局；「開始多人戰局」還不能按時會寫誰尚未準備，能按時會寫地圖、隊伍模式、核能規則與開始後房間鎖定。「公開邀請」已公開時停留說明會改寫取消後果：清單下架但房間不關閉、拿到房號仍可加入。複製房號／連結與分享會寫目前房號，「先玩 AI」會寫要先公開邀請、或已有玩家加入不能先玩的原因。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('房間聊天室資訊')){
  pauseHelp.textContent+='房間聊天室資訊：聊天室按鈕停留時會寫目前開啟或收起、有幾則未讀；收件對象會寫目前是傳給所有真人玩家還是私訊給誰、房間內可私訊的真人有幾名，並明說 AI 不會收到聊天訊息。輸入框會寫最多 240 字與目前字數，送出按鈕會寫收件人；靜音單一玩家後，他的訊息只顯示「訊息已靜音」，不影響對方遊玩；訊息尚未全員確認時可按「重試」只重送給尚未收到的人。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('洽談面板資訊')){
  pauseHelp.textContent+='洽談面板資訊：公開邀請洽談的按鈕停留時會寫按下後果：「接受邀請並加入」才真正加入房間並佔席位，「離開洽談」不加入房間，房主「結束洽談」不影響房間與公開邀請；「靜音對方」只讓對方訊息顯示已靜音、不會通知對方，「檢舉此對話」會寫檢舉紀錄不含聊天內容或原始 IP、送出後不能再檢舉同一場。輸入框會寫傳給誰、最多 240 字與目前字數，並提醒 5 分鐘沒有訊息洽談會自動結束。'
}
if(pauseHelp&&!pauseHelp.textContent?.includes('應邀挑戰資訊')){
  pauseHelp.textContent+='應邀挑戰資訊：先玩 AI 等公開邀請時，有人應邀會跳出對話框，寫明對方名稱與勢力、房間代碼、目前 AI 戰局地圖／時代／已進行時間，並提醒對話框開啟時 AI 戰局不會暫停；應戰會結束 AI 戰局、鎖定房間並下架邀請，重新開始公平 1 對 1，婉拒則繼續 AI 戰局、邀請保持開啟，但這位應邀玩家會被請離。地圖操作提示開局約 10 秒後自動收合，按「?」可再顯示，停留時會寫完整操作內容。'
}

// 第 89 輪：主畫面稱呼、公開邀戰與勢力選取資訊正確化（只改 main.ts，不新增按鈕）。
// 原本主畫面「主堡顯示名稱」輸入框與「公開邀戰」勾選只有標籤，
// 看不出目前實際會顯示什麼稱呼、還能打幾字、稱呼會出現在哪裡、
// 留空或用預設稱呼有什麼後果；勾選後建立房間會自動公開、
// 清單顯示房號與稱呼約 30 分鐘也沒寫。勢力按鈕只有顏色與勾勾
// 表示選取，朗讀聽不出目前選了哪個勢力。本輪補齊：稱呼欄寫
// 目前正規化後稱呼與字數、< > 會被移除、存在本機下次沿用、
// 用於主城顯示與公開邀請名稱，留空顯示「玩家」且不能公開邀戰、
// 不留公開戰績；公開邀戰勾選寫目前勾選狀態與自動公開後果，
// 稱呼不可辨識時明說要先填稱呼；摘要行停留／朗讀同步全文；
// 勢力按鈕同步 aria-pressed 並寫目前是否已選取。全部本機顯示
// 文字，不改稱呼、公開邀請、勢力、平衡與同步格式。
{
  const syncOpeningIdentityInfo=()=>{
    const nicknameEl=document.getElementById('player-nickname') as HTMLInputElement|null
    const publicInviteEl=document.getElementById('open-public-invite') as HTMLInputElement|null
    const summaryEl=document.getElementById('opening-choice-summary')
    if(nicknameEl){
      const normalized=normalizeOpeningNickname(nicknameEl.value)
      const identifiable=isIdentifiableName(normalized)
      const nicknameText=normalized
        ?`主堡顯示名稱資訊：目前稱呼「${normalized}」（${normalized.length}／16 字），會顯示在你的主城上，也是公開邀請清單上的顯示名稱；稱呼存在這部裝置，下次開局自動沿用。輸入的 < 與 > 會被移除，頭尾空白不算。${identifiable?'這個稱呼可以公開邀戰，公開邀請對局結束後可留下公開戰績。':'這個稱呼屬於預設稱呼，不能公開邀戰，也不會留下公開戰績；想公開邀戰請改一個能認出你的稱呼。'}`
        :'主堡顯示名稱資訊：目前未填稱呼（0／16 字），戰場上會顯示「玩家」；未填稱呼不能公開邀戰，公開邀請對局也不會留下公開戰績。填寫後會顯示在你的主城上，也是公開邀請清單上的顯示名稱，並存在這部裝置下次沿用；輸入的 < 與 > 會被移除。'
      if(nicknameEl.title!==nicknameText){nicknameEl.title=nicknameText;nicknameEl.setAttribute('aria-label',nicknameText)}
      if(publicInviteEl){
        const publicText=publicInviteEl.checked
          ?identifiable
            ?`公開邀戰資訊：目前已勾選。建立真人房間後會自動公開邀請，首頁公開邀請清單會顯示房號與你的稱呼「${normalized}」，約 30 分鐘後自動下架；其他玩家可直接應戰，也可以先玩 AI 等人應戰。取消勾選則只和拿到房號的朋友玩。`
            :'公開邀戰資訊：目前已勾選，但稱呼尚未填寫或屬於預設稱呼，還不能公開；請先在上方填一個能認出你的稱呼，建立房間後才會自動公開邀請，首頁清單會顯示房號與稱呼約 30 分鐘。'
          :'公開邀戰資訊：目前未勾選。建立真人房間後邀請不會自動公開，只有拿到房號、加入連結或 QR Code 的朋友能加入；想讓首頁公開邀請清單顯示房號與你的稱呼約 30 分鐘，請勾選這一項（需要先填能認出你的稱呼）。'
        if(publicInviteEl.title!==publicText){publicInviteEl.title=publicText;publicInviteEl.setAttribute('aria-label',publicText)}
      }
    }
    if(summaryEl){
      const summaryText=`開局選擇摘要：${summaryEl.textContent??''}。稱呼會顯示在主城與公開邀請清單，存在這部裝置下次沿用；公開邀戰勾選後，建立房間會自動公開約 30 分鐘。`
      if(summaryEl.getAttribute('title')!==summaryText){summaryEl.setAttribute('title',summaryText);summaryEl.setAttribute('aria-label',summaryText)}
    }
    for(const button of Array.from(document.querySelectorAll<HTMLButtonElement>('#faction-options .faction-choice'))){
      const faction=FACTIONS[button.dataset.faction as Faction]
      if(!faction)continue
      const selected=button.classList.contains('active')
      button.setAttribute('aria-pressed',String(selected))
      const factionText=`選擇勢力資訊：${faction.name}：${faction.slogan}。${selected?'目前已選取這個勢力，開局會用這個勢力出戰；點其他勢力可改選。':'目前未選取，點按改選這個勢力；已選取的勢力會以勾勾與外框標示。'}`
      if(button.title!==factionText){button.title=factionText;button.setAttribute('aria-label',factionText)}
    }
  }
  document.getElementById('player-nickname')?.addEventListener('input',syncOpeningIdentityInfo)
  document.getElementById('player-nickname')?.addEventListener('change',syncOpeningIdentityInfo)
  document.getElementById('open-public-invite')?.addEventListener('change',syncOpeningIdentityInfo)
  document.getElementById('nuclear-era-enabled')?.addEventListener('change',()=>window.setTimeout(syncOpeningIdentityInfo,0))
  for(const button of Array.from(document.querySelectorAll<HTMLButtonElement>('#faction-options .faction-choice')))button.addEventListener('click',()=>window.setTimeout(syncOpeningIdentityInfo,0))
  syncOpeningIdentityInfo()
}
if(pauseHelp&&!pauseHelp.textContent?.includes('主畫面稱呼與公開邀戰資訊')){
  pauseHelp.textContent+='主畫面稱呼與公開邀戰資訊：主畫面「主堡顯示名稱」停留時會寫目前稱呼與字數（最多 16 字，< 與 > 會被移除），稱呼會顯示在主城與公開邀請清單並存在本機下次沿用；未填或用預設稱呼時戰場顯示「玩家」、不能公開邀戰、也不留公開戰績。「公開邀戰」勾選停留時會寫目前是否勾選，勾選後建立房間會自動公開，首頁清單顯示房號與稱呼約 30 分鐘，未勾選只和拿到房號的朋友玩。勢力按鈕停留與朗讀會寫目前是否已選取。'
}

// 第 90 輪：主畫面單人開局、房號輸入、公開邀請顯示名稱與
// 房間席位資訊正確化（只改 main.ts，不新增按鈕）。原本「單人
// 對抗 AI」按鈕看不出會用哪張地圖、幾方、什麼難度與勢力開局；
// 房號輸入框看不出目前輸入幾碼、是否完整、貼上連結會怎樣；
// 「公開邀請顯示名稱」看不出與上方主堡顯示名稱誰優先、留空或
// 超過字數會怎樣；「真人房間席位」看不出空席由誰接手、聯盟
// 模式為什麼不能改。本輪補齊：單人開局按鈕寫目前地圖／戰局／
// AI 難度／核能規則／勢力；房號欄寫目前碼數與驗證結果、貼上
// 加入連結自動取出房號、Enter 直接加入；邀請顯示名稱寫實際會
// 公開的名稱與優先順序；席位選單寫目前席數、空席 AI 接手與
// 聯盟模式鎖定原因。全部本機顯示文字，不改開局、加入房間、
// 公開邀請、席位、平衡與同步格式；主畫面排列未動。
{
  const syncOpeningStartInfo=()=>{
    const playButton=document.getElementById('play') as HTMLButtonElement|null
    if(playButton){
      const mapText=(document.getElementById('map-choice') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'海峽'
      const sizeText=(document.getElementById('match-size') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'1v1 對抗 AI'
      const difficultyText=(document.getElementById('ai-difficulty') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'容易'
      const nuclearOn=(document.getElementById('nuclear-era-enabled') as HTMLInputElement|null)?.checked===true
      const playText=`單人開局資訊：按下立刻用目前選擇開局——地圖「${mapText}」、${sizeText}、AI 難度「${difficultyText}」、核能時代規則${nuclearOn?'開啟':'關閉'}、你的勢力「${FACTIONS[chosen].name}」。單人戰局不需要網路連線，可隨時暫停、調整速度與儲存戰局；想改地圖、難度或勢力，先在主畫面改好再按。`
      if(playButton.title!==playText){playButton.title=playText;playButton.setAttribute('aria-label',playText)}
    }
    const roomCodeEl=document.getElementById('room-code') as HTMLInputElement|null
    if(roomCodeEl){
      const validated=validateRoomCode(roomCodeEl.value)
      const codeText=validated.ok
        ?`房間代碼資訊：目前房號「${validated.code}」已完整（6／6 碼），按「加入房間」或 Enter 就會連線到朋友的房間；加入後按「準備開戰」，全員準備後由房主開始。`
        :roomCodeEl.value.trim()
          ?`房間代碼資訊：${validated.message}房號是 6 碼英數，輸入時會自動轉大寫並去掉符號；也可以直接貼上朋友的加入連結，會自動取出房號。`
          :'房間代碼資訊：目前尚未輸入（0／6 碼）。輸入朋友分享的 6 碼英數房號，或直接貼上加入連結（會自動取出房號），再按「加入房間」或 Enter 連線。'
      if(roomCodeEl.title!==codeText){roomCodeEl.title=codeText;roomCodeEl.setAttribute('aria-label',codeText)}
    }
    const inviteNicknameEl=document.getElementById('invite-nickname') as HTMLInputElement|null
    if(inviteNicknameEl){
      const primary=normalizeOpeningNickname((document.getElementById('player-nickname') as HTMLInputElement|null)?.value??'')
      const displayName=resolveInviteDisplayName(primary,inviteNicknameEl.value)
      const inviteText=displayName
        ?`公開邀請顯示名稱資訊：公開邀請時清單會顯示「${displayName}」。上方主堡顯示名稱優先，這一欄只在上方未填或屬於預設稱呼時才會用到；名稱最多顯示 16 字，< 與 > 會被移除。`
        :'公開邀請顯示名稱資訊：目前還沒有能公開的名稱，上方主堡顯示名稱與這一欄都未填或屬於預設稱呼，公開邀請前必須先填一個能認出你的稱呼。名稱最多顯示 16 字，< 與 > 會被移除；上方主堡顯示名稱優先。'
      if(inviteNicknameEl.title!==inviteText){inviteNicknameEl.title=inviteText;inviteNicknameEl.setAttribute('aria-label',inviteText)}
    }
    const roomSizeEl=document.getElementById('room-size') as HTMLSelectElement|null
    if(roomSizeEl){
      const teamText=(document.getElementById('team-mode') as HTMLSelectElement|null)?.selectedOptions[0]?.textContent??'自由混戰'
      const sizeText=roomSizeEl.disabled
        ?`真人房間席位資訊：目前 ${roomSizeEl.value} 席，由多人隊伍「${teamText}」自動決定，不能另外更改；想自選席數請先把多人隊伍改回自由混戰。開戰時沒有真人加入的空席由 AI 接手。`
        :`真人房間席位資訊：目前 ${roomSizeEl.value} 席（可選 2／4／6／8 席），建立真人房間時生效，選擇會存在這部裝置下次沿用。開戰時沒有真人加入的空席由 AI 接手；多人隊伍改成聯盟時席數會自動鎖定。`
      if(roomSizeEl.title!==sizeText){roomSizeEl.title=sizeText;roomSizeEl.setAttribute('aria-label',sizeText)}
    }
  }
  for(const id of ['map-choice','match-size','ai-difficulty','team-mode','room-size'])document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncOpeningStartInfo,0))
  document.getElementById('nuclear-era-enabled')?.addEventListener('change',()=>window.setTimeout(syncOpeningStartInfo,0))
  for(const id of ['room-code','invite-nickname','player-nickname'])document.getElementById(id)?.addEventListener('input',()=>window.setTimeout(syncOpeningStartInfo,0))
  for(const button of Array.from(document.querySelectorAll<HTMLButtonElement>('#faction-options .faction-choice')))button.addEventListener('click',()=>window.setTimeout(syncOpeningStartInfo,0))
  syncOpeningStartInfo()
}
if(pauseHelp&&!pauseHelp.textContent?.includes('單人開局與房號輸入資訊')){
  pauseHelp.textContent+='單人開局與房號輸入資訊：主畫面「單人對抗 AI」停留時會寫目前地圖、戰局、AI 難度、核能規則與勢力；房號輸入框會寫目前幾碼、是否完整，貼上加入連結會自動取出房號，Enter 直接加入；「公開邀請顯示名稱」會寫實際公開的名稱與主堡顯示名稱優先的規則；「真人房間席位」會寫空席由 AI 接手與聯盟模式鎖定席數的原因。'
}

// 第 91 輪：小地圖開關與下方操作列拖曳把手資訊正確化（只改
// main.ts，不新增按鈕）。原本上方「地圖開／關」與小地圖左邊
// 三角形只寫顯示／收起，看不出目前狀態、三角形會轉 180 度、
// 收起後小地圖下令不能用、選擇會記住；下方操作列上緣把手
// 只寫上下拖曳，看不出目前高度、可拉範圍、方向鍵微調與雙擊
// 還原。本輪補齊：小地圖開關與三角形同步目前顯示／收起與
// 後果；把手同步目前高度、可調整範圍與已到最高／最低，並補
// aria-valuemin／max／now／valuetext。全部本機顯示文字，不改
// 小地圖顯示、操作列高度、平衡與同步格式；上游版沒有這兩個
// 控制時自動略過，不影響原版畫面。
{
  const minimapToggleEl=document.getElementById('minimap-toggle') as HTMLButtonElement|null
  const minimapCollapseEl=document.getElementById('minimap-collapse') as HTMLButtonElement|null
  const bottomHudResizeEl=document.getElementById('bottom-hud-resize') as HTMLElement|null
  const syncMinimapInfo=()=>{
    if(!minimapToggleEl&&!minimapCollapseEl)return
    const visible=minimapToggleEl?minimapToggleEl.getAttribute('aria-pressed')==='true':minimapCollapseEl!.classList.contains('minimap-shown')
    const text=visible
      ?'小地圖資訊：左下角整張小地圖目前顯示中。按這裡、點地圖左邊的三角形或按 M 可收起，三角形會轉 180 度；收起不影響戰局，只是不能在小地圖上點選移動鏡頭或右鍵下令。選擇會存在這部裝置，下次沿用。'
      :'小地圖資訊：左下角整張小地圖目前收起中（第一次玩預設收起）。按這裡、點左邊的三角形或按 M 可顯示整張地圖，三角形會轉 180 度；顯示後可在小地圖上點選移動鏡頭、右鍵下令。選擇會存在這部裝置，下次沿用。'
    for(const el of [minimapToggleEl,minimapCollapseEl])if(el&&el.title!==text){el.title=text;el.setAttribute('aria-label',text)}
  }
  const syncBottomHudInfo=()=>{
    if(!bottomHudResizeEl)return
    const min=innerWidth<=600?150:118,max=Math.max(180,Math.round(innerHeight*.55))
    let saved=0;try{saved=Number(localStorage.getItem('nanhai-bottom-hud-height-v1'))||0}catch{}
    const current=bottomHud.offsetHeight
    const heightText=current>0?`目前高度約 ${current} 像素`:saved>0?`目前設定高度 ${saved} 像素，進戰場後生效`:'目前是預設高度，進戰場後依螢幕大小自動排版'
    const limitText=current>0&&current>=max?'已經拉到最高，不能再拉高；往下拖可拉低。':current>0&&current<=min?'已經拉到最低，不能再拉低；往上拖可拉高。':`可調整範圍 ${min}–${max} 像素（最高約占畫面高度 55%，不會擋住整個戰場）。`
    const text=`下方操作列資訊：${heightText}。抓住操作列上緣上下拖曳可拉高或拉低，聚焦把手後按上下方向鍵每次微調 14 像素，雙擊還原預設高度。${limitText}高度會存在這部裝置，下次沿用；拉高時指令區看得更多，戰場可見範圍會變小。`
    if(bottomHudResizeEl.title!==text){bottomHudResizeEl.title=text;bottomHudResizeEl.setAttribute('aria-label',text)}
    bottomHudResizeEl.setAttribute('aria-valuemin',String(min))
    bottomHudResizeEl.setAttribute('aria-valuemax',String(max))
    const now=current>0?current:saved
    if(now>0){bottomHudResizeEl.setAttribute('aria-valuenow',String(Math.round(now)));bottomHudResizeEl.setAttribute('aria-valuetext',`下方操作列高度約 ${Math.round(now)} 像素，可調整 ${min}–${max} 像素`)}
  }
  const syncLayoutInfo=()=>{syncMinimapInfo();syncBottomHudInfo()}
  minimapToggleEl?.addEventListener('click',()=>window.setTimeout(syncLayoutInfo,0))
  minimapCollapseEl?.addEventListener('click',()=>window.setTimeout(syncLayoutInfo,0))
  window.addEventListener('keydown',event=>{if(event.key.toLowerCase()==='m')window.setTimeout(syncLayoutInfo,0)})
  bottomHudResizeEl?.addEventListener('pointermove',()=>window.setTimeout(syncBottomHudInfo,0))
  bottomHudResizeEl?.addEventListener('pointerup',()=>window.setTimeout(syncBottomHudInfo,0))
  bottomHudResizeEl?.addEventListener('dblclick',()=>window.setTimeout(syncBottomHudInfo,0))
  bottomHudResizeEl?.addEventListener('keydown',()=>window.setTimeout(syncBottomHudInfo,0))
  window.addEventListener('resize',()=>window.setTimeout(syncBottomHudInfo,0))
  syncLayoutInfo()
  if((minimapToggleEl||bottomHudResizeEl)&&pauseHelp&&!pauseHelp.textContent?.includes('小地圖與操作列資訊')){
    pauseHelp.textContent+='小地圖與操作列資訊：上方「地圖開／關」與小地圖左邊三角形停留時會寫目前顯示或收起、三角形轉 180 度、按 M 也可切換，選擇會記住；下方操作列上緣把手停留時會寫目前高度與可調整範圍，上下拖曳拉高拉低、方向鍵每次微調 14 像素、雙擊還原預設，高度會記住。'
  }
}


// 第 92 輪：鏡頭速度、移動按鍵與戰場介面大小資訊正確化（只改
// main.ts，不新增按鈕）。原本戰場選單裡「鍵盤／邊緣平移速度」
// 與「戰場介面大小」滑桿停留時只寫點兩下還原預設，看不出目前
// 數值、影響範圍與拉到極限的後果；「相機移動按鍵」下拉選單
// 看不出兩種配置各是哪幾顆鍵、方向鍵是否照樣可用。本輪補齊：
// 速度滑桿同步目前數值與相對預設的快慢、只影響鍵盤與邊緣
// 平移不影響滾輪縮放；按鍵配置同步目前上下左右對應鍵與方向鍵
// 永遠可用；介面大小同步目前百分比、放大縮小的取捨與小螢幕
// 注意事項。全部本機顯示文字，不改鏡頭、介面大小、平衡與
// 同步格式；上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const cameraSpeedEl=document.getElementById('camera-speed') as HTMLInputElement|null
  const cameraKeysEl=document.getElementById('camera-key-preset') as HTMLSelectElement|null
  const hudScaleEl=document.getElementById('hud-scale') as HTMLInputElement|null
  const syncCameraSpeedInfo=()=>{
    if(!cameraSpeedEl)return
    const value=Number(cameraSpeedEl.value)||590
    const relative=value===590?'就是預設速度':`約為預設速度的 ${Math.round(value/590*100)}%`
    const limit=value>=1200?'已經是最快，不能再快；往左拉可放慢。':value<=200?'已經是最慢，不能再慢；往右拉可加快。':'可調整範圍 200–1200 單位／秒，每格 10。'
    const text=`鏡頭速度資訊：目前 ${value} 單位／秒，${relative}。這個速度只影響鍵盤移動鍵、方向鍵與滑鼠移到戰場邊緣 24 像素內的邊緣平移，不影響滾輪縮放。${limit}點兩下還原預設值 590 單位／秒；選擇會存在這部裝置，下次沿用。`
    if(cameraSpeedEl.title!==text){cameraSpeedEl.title=text;cameraSpeedEl.setAttribute('aria-label',text)}
  }
  const syncCameraKeysInfo=()=>{
    if(!cameraKeysEl)return
    const ijkl=cameraKeysEl.value==='ijkl'
    const text=ijkl
      ?'鏡頭按鍵資訊：目前用 IJKL 移動鏡頭，I 上、K 下、J 左、L 右；QWSD 不再移動鏡頭。方向鍵永遠可用，不受這個設定影響。改選後立即生效，選擇會存在這部裝置，下次沿用。'
      :'鏡頭按鍵資訊：目前用 QWSD 移動鏡頭（預設），W 上、S 下、Q 左、D 右；IJKL 不移動鏡頭。方向鍵永遠可用，不受這個設定影響。改選後立即生效，選擇會存在這部裝置，下次沿用。'
    if(cameraKeysEl.title!==text){cameraKeysEl.title=text;cameraKeysEl.setAttribute('aria-label',text)}
  }
  const syncHudScaleInfo=()=>{
    if(!hudScaleEl)return
    const value=Number(hudScaleEl.value)||100
    const relative=value===100?'就是預設大小':value>100?`比預設大 ${value-100}%`:`比預設小 ${100-value}%`
    const limit=value>=125?'已經是最大，不能再大；往左拉可縮小。':value<=85?'已經是最小，不能再小；往右拉可放大。':'可調整範圍 85%–125%，每格 5%。'
    const caution=value>100?'介面變大後文字與按鈕比較好按，但戰場看得到的範圍變小；螢幕小或下方有 Windows 工作列時，不要拉到擋住操作列。':value<100?'介面變小後戰場看得到的範圍變大，但文字也會跟著變小，不要小到看不清楚。':''
    const text=`戰場介面大小資訊：目前 ${value}%，${relative}，會一起縮放上方狀態列、下方操作列、提示與警報橫幅。${caution}${limit}點兩下還原預設值 100%；選擇會存在這部裝置，下次沿用。`
    if(hudScaleEl.title!==text){hudScaleEl.title=text;hudScaleEl.setAttribute('aria-label',text)}
  }
  const syncCameraSettingsInfo=()=>{syncCameraSpeedInfo();syncCameraKeysInfo();syncHudScaleInfo()}
  cameraSpeedEl?.addEventListener('input',()=>window.setTimeout(syncCameraSpeedInfo,0))
  cameraSpeedEl?.addEventListener('dblclick',()=>window.setTimeout(syncCameraSpeedInfo,0))
  cameraKeysEl?.addEventListener('change',()=>window.setTimeout(syncCameraKeysInfo,0))
  hudScaleEl?.addEventListener('input',()=>window.setTimeout(syncHudScaleInfo,0))
  hudScaleEl?.addEventListener('dblclick',()=>window.setTimeout(syncHudScaleInfo,0))
  syncCameraSettingsInfo()
  if((cameraSpeedEl||cameraKeysEl||hudScaleEl)&&pauseHelp&&!pauseHelp.textContent?.includes('鏡頭與介面設定資訊')){
    pauseHelp.textContent+='鏡頭與介面設定資訊：選單裡「鍵盤／邊緣平移速度」停留時會寫目前速度與相對預設的快慢，只影響鍵盤與邊緣平移、不影響滾輪縮放，點兩下還原 590；「相機移動按鍵」會寫目前 QWSD 或 IJKL 的上下左右對應鍵，方向鍵永遠可用；「戰場介面大小」會寫目前百分比與放大縮小的取捨，點兩下還原 100%，三項選擇都會記住。'
  }
}


// 第 93 輪：主畫面摺疊區與教學入口資訊正確化（只改 main.ts，
// 不新增按鈕）。原本「地圖：…」與「多人／進階設定 · …」兩條
// 摺疊標題只寫目前選擇，看不出目前展開還是收起、裡面有什麼、
// 收起會不會把已選設定或已建立房間弄掉；「實戰教學」按鈕也
// 沒寫按下會先離開目前房間連線。本輪補齊：兩條摺疊標題同步
// 開合狀態、內容清單與目前選擇，明說收起只是藏起畫面、不改
// 設定也不斷開房間；教學入口寫明會離開房間連線與教學進行方式。
// 全部本機顯示文字，不改開局、房間、教學判定、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const mapDetails=document.getElementById('intro-map-settings') as HTMLDetailsElement|null
  const advancedDetails=document.getElementById('intro-advanced-settings') as HTMLDetailsElement|null
  const selectedText=(id:string)=>{const el=document.getElementById(id) as HTMLSelectElement|null;return el?.selectedOptions[0]?.textContent?.trim()||''}
  const syncMapDetailsInfo=()=>{
    const summary=mapDetails?.querySelector('summary');if(!mapDetails||!summary)return
    const open=mapDetails.open
    const text=`地圖摺疊區資訊：目前${open?'已展開':'收起中'}，戰場地圖選「${selectedText('map-choice')||'海峽'}」。${open?'裡面只有戰場地圖選擇（海峽／大陸／群島），點標題可收起；收起只是藏起選項，不會改變已選地圖。':'點標題展開，可改選海峽／大陸／群島；不展開就用目前地圖開局。'}`
    summary.setAttribute('aria-expanded',String(open))
    if(summary.getAttribute('title')!==text){summary.setAttribute('title',text);summary.setAttribute('aria-label',text)}
  }
  const syncAdvancedDetailsInfo=()=>{
    const summary=advancedDetails?.querySelector('summary');if(!advancedDetails||!summary)return
    const open=advancedDetails.open
    const nuclear=(document.getElementById('nuclear-era-enabled') as HTMLInputElement|null)?.checked
    const text=`進階設定摺疊區資訊：目前${open?'已展開':'收起中'}，AI 難度「${selectedText('ai-difficulty')||'容易'}」、多人隊伍「${selectedText('team-mode')||'自由混戰'}」、核能時代${nuclear?'開啟':'關閉'}。${open?'裡面有主堡顯示名稱、公開邀戰、單人戰局、AI 難度、多人隊伍、核能時代規則、聲音設定，以及建立／加入真人房間、公開邀請與南海風雲錄；點標題可收起，收起只是藏起畫面，不會改變已選設定，也不會斷開已建立或已加入的房間。':'建立或加入真人房間、看公開邀請、改稱呼與進階設定，都要先點標題展開；不展開也能直接單人開局或進教學。'}`
    summary.setAttribute('aria-expanded',String(open))
    if(summary.getAttribute('title')!==text){summary.setAttribute('title',text);summary.setAttribute('aria-label',text)}
  }
  const syncIntroDetailsInfo=()=>{syncMapDetailsInfo();syncAdvancedDetailsInfo()}
  mapDetails?.addEventListener('toggle',syncMapDetailsInfo)
  advancedDetails?.addEventListener('toggle',syncAdvancedDetailsInfo)
  for(const id of ['map-choice','ai-difficulty','team-mode','nuclear-era-enabled']){
    document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncIntroDetailsInfo,0))
  }
  const tutorialStartEl=document.getElementById('tutorial-start') as HTMLButtonElement|null
  if(tutorialStartEl){
    const text='教學入口資訊：實戰教學共 11 步，前 6 步在練習戰場實作、完成目標才能下一步，後 5 步是參考說明；練習敵軍不會主動攻擊。按下會先離開目前的房間連線（已建立或已加入的房間會斷開），再進入練習戰場；圖片還沒載入完時會先等載入。'
    tutorialStartEl.title=text;tutorialStartEl.setAttribute('aria-label',text)
  }
  syncIntroDetailsInfo()
  if((mapDetails||advancedDetails||tutorialStartEl)&&pauseHelp&&!pauseHelp.textContent?.includes('主畫面摺疊區資訊')){
    pauseHelp.textContent+='主畫面摺疊區資訊：主畫面「地圖」與「多人／進階設定」摺疊標題停留時會寫目前展開或收起、裡面有什麼與目前選擇；收起只是藏起畫面，不會改變已選設定，也不會斷開已建立或已加入的房間，建立／加入房間與公開邀請在進階設定裡面。「實戰教學」停留時會寫按下會先離開目前房間連線，再進入 11 步練習教學。'
  }
}

// 第 94 輪：加入房間面板資訊正確化（只改 main.ts，不新增按鈕）。
// 原本「加入真人房間／加入房間／返回」只有固定說明，看不出面板
// 目前展開還是收起、房號是否完整能不能加入、挑戰送出後為什麼
// 按鈕不能按；「取消應戰」更沒有停留說明。返回後焦點也遺失、
// 房號輸入框按 Esc 不能收起面板。本輪補齊：三顆按鈕與取消應戰
// 依目前狀態同步停留／朗讀全文，加入面板開合同步 aria-expanded，
// 返回或 Esc 收起面板並把焦點還給「加入真人房間」，已填房號保留。
// 全部本機顯示與焦點行為，不改加入、取消、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const joinPanel=document.getElementById('join-room-panel')
  const joinOpenButton=document.getElementById('join-room-open') as HTMLButtonElement|null
  const joinButton=document.getElementById('join-room') as HTMLButtonElement|null
  const joinBackButton=document.getElementById('cancel-join-room') as HTMLButtonElement|null
  const joinCodeInput=document.getElementById('room-code') as HTMLInputElement|null
  const cancelChallengeButton=document.querySelector<HTMLButtonElement>('#join-request-status button')
  const setInfo=(el:HTMLElement|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncJoinPanelInfo=()=>{
    if(!joinPanel||!joinOpenButton||!joinButton||!joinBackButton||!joinCodeInput)return
    const open=!joinPanel.classList.contains('hidden')
    const validated=validateRoomCode(joinCodeInput.value)
    const codeText=validated.ok?`已填房號「${validated.code}」`:'尚未填完整房號'
    joinOpenButton.setAttribute('aria-expanded',String(open))
    joinOpenButton.setAttribute('aria-controls','join-room-panel')
    setInfo(joinOpenButton,`加入房間面板資訊：目前加入面板${open?'已展開':'收起中'}，${codeText}。${open?'在下方輸入朋友分享的 6 碼房號或貼上加入連結，再按「加入房間」連線；按「返回」或 Esc 可收起面板，已填房號會保留。':'點這裡展開，輸入朋友分享的 6 碼房號或貼上加入連結加入房間；展開本身還不會連線。'}`)
    setInfo(joinButton,joinAttemptPending
      ?'加入按鈕資訊：挑戰已送出，正在等待房主回應，所以現在不能重複按。房主接受後會進入房間席位，再按「準備開戰」；想撤回請按「取消應戰」，會斷開這次連線。'
      :validated.ok
        ?`加入按鈕資訊：用房號「${validated.code}」連線到朋友的房間，送出挑戰等待房主回應；加入後按「準備開戰」，全員準備後由房主開始。`
        :`加入按鈕資訊：目前還不能加入，${validated.message}先填完整 6 碼房號（或貼上加入連結自動取出房號），再按這裡連線。`)
    setInfo(joinBackButton,`返回按鈕資訊：只收起加入面板，回到建立或加入的選擇，不會連線、也不會斷開已建立或已加入的房間；${codeText}，已填房號會保留，再點「加入真人房間」可繼續。按 Esc 也可以收起，焦點會回到「加入真人房間」。`)
    setInfo(cancelChallengeButton,publicInviteConversationActive
      ?'取消應戰資訊：婉拒這次公開邀請並斷開洽談連線，不會佔用房間席位；之後可重新選擇其他公開邀請或輸入房號加入。'
      :'取消應戰資訊：撤回已送出的挑戰並斷開這次連線，不會加入房間；之後可重新輸入房號或選擇公開邀請。')
  }
  const closeJoinPanel=()=>{
    if(!joinPanel||!joinOpenButton||joinPanel.classList.contains('hidden'))return
    joinPanel.classList.add('hidden')
    syncJoinPanelInfo()
    joinOpenButton.focus()
  }
  if(joinPanel&&joinOpenButton&&joinButton&&joinBackButton&&joinCodeInput){
    joinBackButton.addEventListener('click',()=>window.setTimeout(()=>{syncJoinPanelInfo();joinOpenButton.focus()},0))
    joinPanel.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!joinAttemptPending){event.preventDefault();event.stopPropagation();closeJoinPanel()}
    })
    joinCodeInput.addEventListener('input',()=>window.setTimeout(syncJoinPanelInfo,0))
    joinOpenButton.addEventListener('click',()=>window.setTimeout(syncJoinPanelInfo,0))
    const joinPanelObserver=new MutationObserver(()=>syncJoinPanelInfo())
    joinPanelObserver.observe(joinPanel,{attributes:true,attributeFilter:['class']})
    joinPanelObserver.observe(joinButton,{attributes:true,attributeFilter:['disabled'],childList:true,characterData:true,subtree:true})
    if(cancelChallengeButton)joinPanelObserver.observe(cancelChallengeButton,{attributes:true,attributeFilter:['hidden'],childList:true,characterData:true,subtree:true})
    syncJoinPanelInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('加入房間面板資訊')){
      pauseHelp.textContent+='加入房間面板資訊：主畫面「加入真人房間」停留時會寫加入面板目前展開或收起與已填房號；「加入房間」會寫房號是否完整、挑戰送出後等待房主回應不能重複按；「返回」只收起面板、不斷開房間，已填房號保留，按 Esc 也可收起並把焦點還給「加入真人房間」；「取消應戰」會寫撤回挑戰並斷開連線的後果。'
    }
  }
}

// 第 95 輪：公開邀請清單重新整理資訊正確化（只改 main.ts，
// 不新增按鈕）。原本「重新整理」只有文字，看不出目前清單有幾場
// 公開邀請、是載入中／載入失敗還是真的沒有邀請，也不知道平常
// 會自動更新、按下去會不會斷開房間。本輪補齊：「重新整理」與
// 公開邀請／風雲錄清單依目前狀態同步停留／朗讀全文，寫明自動
// 更新間隔、背景分頁暫停、離線狀態與重新整理不影響房間與挑戰。
// 全部本機顯示文字，不改邀請、房間、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const refreshButton=document.getElementById('refresh-invites') as HTMLButtonElement|null
  const inviteList=document.getElementById('public-invite-list')
  const historyList=document.getElementById('public-match-list')
  const setInfo=(el:HTMLElement|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const listState=(list:HTMLElement|null,cardSelector:string,unit:string)=>{
    if(!list)return'尚未顯示'
    const count=list.querySelectorAll(cardSelector).length
    if(count)return`目前有 ${count} ${unit}`
    const text=list.textContent??''
    if(/正在集結|正在翻閱/.test(text))return'正在載入中'
    if(/無法載入/.test(text))return'暫時無法載入，稍後會自動再試'
    return`目前沒有${unit==='場公開邀請'?'公開中的邀請':'公開邀請戰績'}`
  }
  const syncInviteRefreshInfo=()=>{
    if(!refreshButton||!inviteList)return
    const inviteState=listState(inviteList,'.public-invite-card','場公開邀請')
    const historyState=listState(historyList,'.public-match-card','場公開戰績')
    const updating=refreshButton.disabled||inviteList.getAttribute('aria-busy')==='true'
    const offline=typeof navigator!=='undefined'&&navigator.onLine===false
    setInfo(refreshButton,`公開邀請重新整理資訊：公開邀請清單${inviteState}，南海風雲錄${historyState}。${updating?'正在更新中，請稍候，不用重複按。':'按這裡立刻重新整理公開邀請與南海風雲錄。'}平常公開邀請每 8 秒、風雲錄每 30 秒自動更新，分頁切到背景時自動更新會暫停，回到前景立刻更新。重新整理不會斷開已建立或已加入的房間，也不會取消已送出的挑戰。${offline?'目前網路中斷，清單暫時無法更新，網路恢復後會自動重新整理。':''}`)
    inviteList.setAttribute('aria-label',`公開邀請清單資訊：${inviteState}，快失效的排前面；點「進房聊聊」先和房主聊天，再決定是否應戰。清單每 8 秒自動更新。`)
    if(historyList)historyList.setAttribute('aria-label',`風雲錄清單資訊：南海風雲錄${historyState}，顯示最近十場公開邀請戰績；每 30 秒自動更新，按「重新整理」可立刻更新。`)
  }
  if(refreshButton&&inviteList){
    const inviteRefreshObserver=new MutationObserver(()=>syncInviteRefreshInfo())
    inviteRefreshObserver.observe(inviteList,{childList:true,attributes:true,attributeFilter:['aria-busy']})
    if(historyList)inviteRefreshObserver.observe(historyList,{childList:true,attributes:true,attributeFilter:['aria-busy']})
    inviteRefreshObserver.observe(refreshButton,{attributes:true,attributeFilter:['disabled'],childList:true,characterData:true,subtree:true})
    window.addEventListener('online',syncInviteRefreshInfo)
    window.addEventListener('offline',syncInviteRefreshInfo)
    document.addEventListener('visibilitychange',syncInviteRefreshInfo)
    syncInviteRefreshInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('公開邀請重新整理資訊')){
      pauseHelp.textContent+='公開邀請重新整理資訊：主畫面公開邀請旁的「重新整理」停留時會寫目前清單有幾場公開邀請、風雲錄有幾場戰績，是載入中、載入失敗還是真的沒有；平常公開邀請每 8 秒、風雲錄每 30 秒自動更新，背景分頁暫停、回到前景立刻更新，按重新整理不會斷開房間、也不會取消已送出的挑戰。'
    }
  }
}

// 第 96 輪：房間分享區資訊正確化（只改 main.ts，
// 不新增按鈕）。原本分享區的房號、邀請公開狀態、加入連結與
// QR Code 只有固定文字，看不出目前房號、邀請是否已公開與
// 何時下架，也不知道加入連結是給朋友的、自己點了會怎樣。
// 本輪補齊：分享區各元素依目前房號與公開狀態同步停留／朗讀
// 全文，寫明朋友加入方式與連結／QR 的後果。全部本機顯示
// 文字，不改房間、邀請、平衡與同步格式；上游版沒有這些
// 控制時自動略過，不影響原版畫面。
{
  const sharePanel=document.getElementById('room-share')
  const shareCode=document.getElementById('room-share-code')
  const visibility=document.getElementById('invite-visibility')
  const shareLink=document.getElementById('room-share-link') as HTMLAnchorElement|null
  const shareUrlCopy=document.getElementById('room-share-url-copy') as HTMLInputElement|null
  const roomQr=document.getElementById('room-qr')
  const publishButton=document.getElementById('publish-invite') as HTMLButtonElement|null
  const setInfo=(el:HTMLElement|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncRoomShareInfo=()=>{
    if(!sharePanel||!shareCode)return
    const code=(shareCode.textContent??'').trim()
    const published=publishButton?.dataset.published==='true'
    setInfo(shareCode,code
      ?`房間分享區資訊：目前房間代碼 ${code}，共 6 碼。朋友按「加入真人房間」輸入這組代碼，或開啟加入連結／掃描 QR Code 自動填入房號，確認後按「加入房間」才會連線；請保持這個房間頁面開啟，不要關閉。`
      :'房間分享區資訊：尚未建立房間，沒有房間代碼；建立真人房間後，這裡會顯示 6 碼房號。')
    setInfo(visibility,published
      ?`邀請公開狀態資訊：邀請已公開，首頁公開邀請清單看得到房號${code?` ${code}`:''} 與你的稱呼，其他玩家可直接進房聊聊應戰；約 30 分鐘後自動下架，開戰或離開房間也會下架。取消公開只會從清單下架，房間不會關閉，拿到房號的朋友仍可加入。`
      :`邀請公開狀態資訊：邀請未公開，首頁公開邀請清單看不到這個房間；只有拿到房號${code?` ${code}`:''}、加入連結或 QR Code 的朋友能加入。按「公開邀請」後才會上架約 30 分鐘。`)
    setInfo(shareLink,code
      ?`加入連結資訊：這是房間 ${code} 的加入連結，複製傳給朋友，朋友開啟後會自動填入房號，確認後按「加入房間」才會連線，不會自動加入。這條連結是給朋友的，自己點只會改網址、不會加入房間；重新整理頁面則會自動填入房號。`
      :'加入連結資訊：尚未建立房間，沒有加入連結；建立真人房間後，這裡會出現可傳給朋友的加入連結。')
    setInfo(shareUrlCopy,code
      ?`加入連結資訊：房間 ${code} 的加入連結欄位，點一下會全選連結文字，再按 Ctrl+C（Mac 按 ⌘+C）手動複製傳給朋友；這個欄位不能編輯，改了也不會改變房號。朋友開啟連結後自動填入房號，確認後按「加入房間」才會連線。`
      :'加入連結資訊：尚未建立房間，加入連結欄位是空的；建立真人房間後，點這裡可全選連結手動複製。')
    setInfo(roomQr,code
      ?`房間 QR Code 資訊：朋友用手機掃描這個 QR Code，會開啟房間 ${code} 的加入連結並自動填入房號，確認後按「加入房間」才會連線，不會自動加入。掃描前請保持這個房間頁面開啟；QR Code 掃不到時，改傳房間代碼或加入連結。`
      :'房間 QR Code 資訊：尚未建立房間，QR Code 還不能掃；建立真人房間後，朋友掃描會開啟加入連結並自動填入房號。')
  }
  if(sharePanel&&shareCode){
    const shareObserver=new MutationObserver(()=>syncRoomShareInfo())
    shareObserver.observe(sharePanel,{childList:true,characterData:true,subtree:true})
    if(publishButton)shareObserver.observe(publishButton,{attributes:true,attributeFilter:['data-published']})
    syncRoomShareInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('房間分享區資訊')){
      pauseHelp.textContent+='房間分享區資訊：建立房間後，分享區的房號、邀請公開狀態、加入連結與 QR Code 停留時會寫目前房號與邀請是否已公開（公開約 30 分鐘自動下架，取消公開不關房間）；加入連結與 QR Code 是給朋友的，朋友開啟或掃描只會自動填入房號，確認後按「加入房間」才連線，自己點連結不會加入房間。'
    }
  }
}
// 第 97 輪：建立房間與大廳狀態資訊正確化（只改 main.ts，
// 不新增按鈕）。原本「建立真人房間」只有固定說明，看不出
// 按下去會用哪張地圖、幾席、哪種隊伍與核能規則建立，
// 建立中／已建立／已加入別人房間時再按會怎樣也不寫；
// 大廳狀態與連線狀態兩行也只有當下文字，TURN 警告出現時
// 看不出還能不能玩。本輪補齊：建立按鈕依目前設定與房間
// 狀態同步停留／朗讀全文，大廳／連線狀態、連線說明與
// 主畫面模式說明補上目前狀態與後果。全部本機顯示文字，
// 不改房間、邀請、平衡與同步格式；上游版沒有這些控制時
// 自動略過，不影響原版畫面。
{
  const createButton=document.getElementById('create-room') as HTMLButtonElement|null
  const lobbyStage=document.getElementById('lobby-stage')
  const networkStatus=document.getElementById('network-status')
  const sharePanel=document.getElementById('room-share')
  const shareCode=document.getElementById('room-share-code')
  const roster=document.getElementById('room-roster')
  const readyButton97=document.getElementById('ready-online')
  const setInfo=(el:HTMLElement|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const setTitleOnly=(el:HTMLElement|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const selectText=(id:string,fallback:string)=>{
    const select=document.getElementById(id) as HTMLSelectElement|null
    return select?.selectedOptions[0]?.textContent?.trim()||fallback
  }
  const syncCreateRoomInfo=()=>{
    if(!createButton)return
    const code=(shareCode?.textContent??'').trim()
    const isHost=!!sharePanel&&!sharePanel.classList.contains('hidden')&&!!code
    const inRoom=!isHost&&((!!roster&&!roster.classList.contains('hidden'))||(!!readyButton97&&!readyButton97.classList.contains('hidden')))
    const busy=createButton.disabled&&(createButton.textContent??'').includes('正在建立')
    const nuclearOn=(document.getElementById('nuclear-era-enabled') as HTMLInputElement|null)?.checked===true
    const autoPublish=(document.getElementById('open-public-invite') as HTMLInputElement|null)?.checked===true
    const settings=`地圖 ${selectText('map-choice','海峽')}、${selectText('team-mode','自由混戰')}、${selectText('room-size','2 席')}、核能時代規則${nuclearOn?'開啟':'關閉'}`
    setInfo(createButton,busy
      ?'建立房間資訊：正在連接訊號服務建立房間，請稍候，不要重複按；成功後會產生 6 碼房號，把房號、加入連結或 QR Code 傳給朋友。'
      :isHost
        ?`建立房間資訊：目前已建立房間 ${code}，你是房主，負責模擬戰局，請保持這個頁面開啟；把房號、加入連結或 QR Code 傳給朋友，空席由 AI 接手。不要再按「建立真人房間」，再按會重新建立一間新房間並換新房號，原房間的朋友要用新房號重新加入。`
        :inRoom
          ?'建立房間資訊：目前已在別人的房間裡；按「建立真人房間」會離開目前房間，改由你當房主建立一間新房間並產生新房號。想留在目前房間就不要按這裡。'
          :`建立房間資訊：按下去會用目前設定建立真人房間（${settings}），建立後產生 6 碼房號，把房號、加入連結或 QR Code 傳給朋友；你是房主，負責模擬戰局，請保持頁面開啟，空席由 AI 接手。${autoPublish?'你已勾選公開邀戰，建立後會自動公開邀請（需要可辨識的稱呼）。':'目前未勾選公開邀戰，建立後邀請不會自動公開，只有拿到房號的朋友能加入。'}`)
    const stageText=(lobbyStage?.textContent??'').trim()
    if(stageText)setTitleOnly(lobbyStage,`大廳狀態資訊：目前狀態是「${stageText}」這一行會隨建立房間、朋友加入與準備狀態自動更新，不用重新整理頁面；照著裡面寫的下一步做即可。`)
    const statusText=(networkStatus?.textContent??'').trim()
    if(statusText){
      const turnNote=/TURN|中繼|STUN|直連/.test(statusText)
        ?'裡面提到的 TURN 中繼未開啟是指改用直連：多數家用網路可以直接連線照常玩，學校或公司等嚴格網路可能連不上，連不上時可改用手機熱點再試。'
        :''
      setTitleOnly(networkStatus,`連線狀態資訊：目前訊息是「${statusText}」這一行會隨連線進度自動更新。${turnNote}`)
    }
    setTitleOnly(document.querySelector('.network-heading'),'建立或加入真人房間資訊：自己開房間按「建立真人房間」當房主；朋友已開好房間就按「加入真人房間」輸入 6 碼房號，或從下方公開邀請進房聊聊。不需要建立遊戲帳號。')
    setTitleOnly(document.querySelector('.network-guide'),'真人連線說明資訊：建立房間的一方負責模擬戰局，所以房主請保持頁面開啟不要關閉；其他玩家輸入房號、開啟加入連結或掃 QR Code 加入，確認後按「加入房間」才連線。不需要建立遊戲帳號，空席由 AI 接手。')
    setTitleOnly(document.querySelector('.intro-foot'),'模式說明資訊：單人可選 1v1 或四方 AI 混戰；多人房間席位可選 2／4／6／8 席，自由混戰各自為戰，聯盟模式 2v2／3v3／4v4 自動分兩隊，隊友共享視野，摧毀對方聯盟全部主城獲勝。')
  }
  if(createButton){
    const createObserver=new MutationObserver(()=>syncCreateRoomInfo())
    for(const el of [createButton,lobbyStage,networkStatus,sharePanel,shareCode,roster,readyButton97]){
      if(el)createObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class','disabled']})
    }
    for(const id of ['map-choice','team-mode','room-size','nuclear-era-enabled','open-public-invite']){
      document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncCreateRoomInfo,0))
    }
    syncCreateRoomInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('建立房間資訊')){
      pauseHelp.textContent+='建立房間資訊：主畫面「建立真人房間」停留時會寫將用哪張地圖、幾席、哪種隊伍與核能規則建立，以及有沒有勾選自動公開邀戰；建立中不要重複按，已建立或已加入別人房間時再按會換一間新房間並換新房號。大廳狀態與連線狀態兩行停留時會寫目前狀態，出現 TURN 中繼警告時是改用直連，多數家用網路可照常玩，嚴格網路連不上可改用手機熱點。'
    }
  }
}

// 第 98 輪：主畫面標題、勢力標題與核能時代規則勾選資訊
// 正確化（只改 main.ts，不新增按鈕）。原本主畫面標題與
// 「選擇你的勢力」只有名稱，看不出目前選的是哪個勢力、
// 改選會不會影響房間準備狀態；「核能時代規則」勾選也
// 只有標籤，看不出目前開或關、關掉少了什麼、已加入
// 別人房間時為什麼不能改。本輪補齊：標題與勢力標題
// 同步目前選擇，核能勾選同步開關、後果與鎖定原因。
// 全部本機顯示文字，不改勢力、核能規則、平衡與同步
// 格式；上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const nuclearToggle98=document.getElementById('nuclear-era-enabled') as HTMLInputElement|null
  const factionHeading98=document.querySelector('.faction-heading')
  const introOverline98=document.querySelector('.intro-panel .overline')
  const introDesc98=document.querySelector('.intro-panel > p')
  const setInfo98=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncIntroHeadingInfo=()=>{
    const activeFaction=document.querySelector('#faction-options .faction-choice.active')
    const factionName=activeFaction?.querySelector('strong')?.textContent?.trim()??''
    const factionSlogan=activeFaction?.querySelector('small')?.textContent?.trim()??''
    if(factionName)setInfo98(factionHeading98,`勢力選擇資訊：目前選的是「${factionName}」${factionSlogan?`（${factionSlogan}）`:''}，開局會用這個勢力出戰，點下方其他勢力卡可改選；選擇存在這部裝置，下次打開沿用。已在真人房間等待時改選，會取消自己的準備狀態並通知房間，改完要重新按「準備開戰」。`)
    setInfo98(introOverline98,'南海爭霸資訊：即時戰略遊戲，拓荒採集、築城發展、集結陸海空三軍，目標是摧毀所有敵方聯盟的主城。單人對抗 AI、實戰教學與真人房間都在這一頁選擇，不需要建立遊戲帳號。')
    setInfo98(introDesc98,'南海爭霸資訊：先派拓荒者採集食物、木材、石材與金屬，蓋建築、訓練部隊並逐級升級時代；摧毀所有敵方聯盟的主城獲勝，自己的主城倒下且聯盟主城全滅就戰敗。')
    if(nuclearToggle98){
      const nuclearText=nuclearToggle98.disabled
        ?`核能時代規則資訊：目前已加入別人的房間，這項規則由房主決定，不能自己改；本局核能時代規則目前${nuclearToggle98.checked?'開啟，可逐級升到第五時代核能時代':'關閉，只開放前四個時代'}。想用自己的規則，請離開房間自己建立房間，或開單人戰局。`
        :nuclearToggle98.checked
          ?'核能時代規則資訊：目前已勾選開啟。新戰局可逐級升到第五時代核能時代，之後才能蓋核電廠、研發戰略核武並生產 B-2 核轟炸機，升級成本寫在勾選下方說明。選擇存在這部裝置，下次打開沿用；已建立真人房間的房主改這項，會取消準備狀態，大家要重新準備。'
          :'核能時代規則資訊：目前未勾選，已關閉。新戰局只開放前四個時代（到新能源時代），沒有核電廠、戰略核武與 B-2 核轟炸機；想玩核能時代要在開局前勾選，已開戰不能中途改，要返回主畫面重新開始。選擇存在這部裝置，下次打開沿用。'
      setInfo98(nuclearToggle98,nuclearText)
      setInfo98(nuclearToggle98.closest('label'),nuclearText)
    }
  }
  if(nuclearToggle98||factionHeading98){
    nuclearToggle98?.addEventListener('change',()=>window.setTimeout(syncIntroHeadingInfo,0))
    for(const button of Array.from(document.querySelectorAll('#faction-options .faction-choice'))){
      button.addEventListener('click',()=>window.setTimeout(syncIntroHeadingInfo,0))
    }
    const introInfoObserver=new MutationObserver(()=>syncIntroHeadingInfo())
    if(nuclearToggle98)introInfoObserver.observe(nuclearToggle98,{attributes:true,attributeFilter:['disabled']})
    for(const button of Array.from(document.querySelectorAll('#faction-options .faction-choice'))){
      introInfoObserver.observe(button,{attributes:true,attributeFilter:['class']})
    }
    syncIntroHeadingInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('主畫面標題與核能規則資訊')){
      pauseHelp.textContent+='主畫面標題與核能規則資訊：主畫面「選擇你的勢力」停留時會寫目前選的是哪個勢力與加成，改選會存在本機，已在房間等待時改選會取消準備狀態。「核能時代規則」勾選停留時會寫目前開啟或關閉：開啟可升到第五時代核能時代並蓋核電廠、研發戰略核武與生產 B-2，關閉只開放前四個時代；已加入別人房間時這項由房主決定、不能自己改。'
    }
  }
}

// 第 99 輪：聖誕彩蛋與公開戰績城市同意資訊正確化（只改
// main.ts，不新增按鈕）。原本主畫面聖誕星星只有「開啟聖誕
// 驚喜」，看不出只在 12 月出現、打開會不會影響戰局；禮物
// 按鈕拆開前後看不出差別；關閉／收下祝福看不出會回到哪裡。
// 「同意在公開戰績顯示網路估算城市」勾選也看不出目前同意
// 或不同意、城市怎麼估算、加入房間後為什麼不能改。本輪
// 補齊：彩蛋入口、拆禮物前後、關閉後果與城市同意三種狀態
// 同步停留／朗讀。全部本機顯示文字，不改彩蛋、戰績、平衡
// 與同步格式；上游版沒有這些控制時自動略過。
{
  const christmasTrigger99=document.getElementById('christmas-easter-trigger')
  const christmasGift99=document.getElementById('christmas-open-gift')
  const christmasClose99=document.getElementById('christmas-close')
  const christmasAccept99=document.getElementById('christmas-accept')
  const shareCity99=document.getElementById('share-city') as HTMLInputElement|null
  const setInfo99=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncFestiveConsentInfo=()=>{
    setInfo99(christmasTrigger99,'聖誕彩蛋資訊：這顆星星只在 12 月（台灣時間）出現在主畫面，點按開啟聖誕補給驚喜；只是節日祝福，不會給額外兵力或資源，也不會影響房間、邀請與戰局。')
    if(christmasGift99){
      const opened=christmasGift99.getAttribute('aria-expanded')==='true'
      setInfo99(christmasGift99,opened?'聖誕禮物資訊：祝福已經拆開，下方是給指揮官的一封信；再按不會有新的禮物，也不會影響戰局。':'聖誕禮物資訊：點按打開船上的禮物，會顯示一封祝福信；禮物裡沒有額外兵力或資源，不會影響戰局。')
    }
    setInfo99(christmasClose99,'關閉聖誕驚喜資訊：關掉這個視窗回到主畫面大廳，焦點會回到星星按鈕；也可以按 Esc 或點視窗外空白處關閉，不會影響房間與戰局。')
    setInfo99(christmasAccept99,'收下祝福資訊：收下節日祝福並返回主畫面大廳，焦點會回到星星按鈕；祝福不含額外兵力或資源，不會改變任何戰局設定。')
    if(shareCity99){
      const cityText=shareCity99.disabled
        ?`公開戰績城市資訊：目前已建立或加入真人房間，這項同意已在連線時送出，不能中途改；本局目前${shareCity99.checked?'同意，公開邀請對局結束後，公開戰績會顯示以網路估算的城市（不讀 GPS）':'不同意，公開戰績不會顯示你的城市'}。想改請離開房間，回到主畫面改好再重新建立或加入。`
        :shareCity99.checked
          ?'公開戰績城市資訊：目前已勾選同意。公開邀請對局結束後，若留下公開戰績，會顯示以網路連線估算的城市，不會讀取 GPS，也不會顯示詳細地址；單人與未公開的對局不受影響。選擇存在這部裝置，下次打開沿用；建立或加入房間後就不能中途改。'
          :'公開戰績城市資訊：目前未勾選，不同意顯示城市。公開邀請對局結束後，即使留下公開戰績，也不會顯示你的城市；不影響加入房間與遊玩。選擇存在這部裝置，下次打開沿用；建立或加入房間後就不能中途改。'
      setInfo99(shareCity99,cityText)
      setInfo99(shareCity99.closest('label'),cityText)
    }
  }
  if(christmasTrigger99||shareCity99){
    christmasGift99?.addEventListener('click',()=>window.setTimeout(syncFestiveConsentInfo,0))
    shareCity99?.addEventListener('change',()=>window.setTimeout(syncFestiveConsentInfo,0))
    const festiveObserver=new MutationObserver(()=>syncFestiveConsentInfo())
    if(shareCity99)festiveObserver.observe(shareCity99,{attributes:true,attributeFilter:['disabled']})
    if(christmasGift99)festiveObserver.observe(christmasGift99,{attributes:true,attributeFilter:['aria-expanded']})
    syncFestiveConsentInfo()
    if(pauseHelp&&!pauseHelp.textContent?.includes('聖誕彩蛋與城市同意資訊')){
      pauseHelp.textContent+='聖誕彩蛋與城市同意資訊：主畫面的聖誕星星只在 12 月出現，停留時會寫明只是節日祝福、不給額外兵力或資源；拆禮物前後、關閉與收下祝福的停留說明會寫目前狀態與返回大廳的後果。「同意在公開戰績顯示網路估算城市」勾選停留時會寫目前同意或不同意：同意時公開邀請對局的公開戰績會顯示以網路估算的城市（不讀 GPS），不同意就不顯示；建立或加入房間後這項已送出、不能中途改。'
    }
  }
}

// 第 100 輪：多人重播下載與重播播放控制資訊正確化（只改
// main.ts，不新增按鈕）。原本戰場選單「下載多人戰局重播」
// 完全沒有停留／朗讀說明，等待房主整理、接收百分比時也
// 看不出在等什麼、能不能重複按；重播播放的暫停按鈕、速度
// 與進度條只有固定說明，看不出目前播放或暫停、幾倍速、
// 播到哪裡。本輪補齊：多人重播按鈕依目前狀態同步說明，
// 重播三個控制同步目前狀態、速度與進度。全部本機顯示
// 文字，不改重播內容、平衡與同步格式；上游版沒有這些
// 控制時自動略過，不影響原版畫面。
{
  const multiplayerReplay100=document.getElementById('download-multiplayer-replay')
  const commandGrid100=document.getElementById('command-grid')
  const setInfo100=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncReplayInfo100=()=>{
    if(multiplayerReplay100){
      const label=(multiplayerReplay100.textContent??'').trim()
      setInfo100(multiplayerReplay100,label.startsWith('接收重播')
        ?`多人重播資訊：正在接收房主傳來的重播檔（${label.replace('接收重播','').trim()||'進行中'}），請保持連線不要離開房間，接收完成會自動下載成檔案；接收中不要重複按。`
        :label.startsWith('等待房主')
          ?'多人重播資訊：已向房主要求這場多人戰局的重播檔，正在等待房主整理與回傳，請保持連線不要離開房間；等待中不要重複按，約 60 秒沒有回傳會提示再試。'
          :'多人重播資訊：下載這場多人戰局的重播檔，結束戰局後可從戰場選單「載入重播」播放。房主按下去直接下載；訪客按下去會向房主索取並接收檔案，接收時請保持連線。下載不會影響目前戰局；若本場指令太多超過儲存上限，會提示無法下載。')
    }
    if(commandGrid100){
      const toggle=commandGrid100.querySelector('#replay-toggle')
      const speed=commandGrid100.querySelector('#replay-speed') as HTMLSelectElement|null
      const seek=commandGrid100.querySelector('#replay-seek') as HTMLInputElement|null
      const timeText=(commandGrid100.querySelector('#replay-time')?.textContent??'').trim()
      const speedText=speed?`${speed.value}×`:'1×'
      if(toggle){
        const label=(toggle.textContent??'').trim()
        setInfo100(toggle,label==='從頭播放'
          ?`重播播放資訊：重播已播完${timeText?`（${timeText}）`:''}，按下去從頭播放；空白鍵或 K 也可操作。重播只是播放錄影，不能下命令，也不會改變原戰局結果。`
          :label==='暫停'
            ?`重播播放資訊：目前正在播放${timeText?`（${timeText}）`:''}，速度 ${speedText}，按下去暫停；空白鍵或 K 也可暫停／繼續，J／L 前後跳 10 秒。重播只是播放錄影，不能下命令。`
            :`重播播放資訊：目前已暫停${timeText?`（${timeText}）`:''}，速度 ${speedText}，按下去繼續播放；空白鍵或 K 也可繼續，J／L 前後跳 10 秒。重播只是播放錄影，不能下命令。`)
      }
      if(speed)setInfo100(speed,`重播速度資訊：目前 ${speedText}，可選 0.5×／1×／2×／4×，也可用 [／] 調整；只改變播放快慢，不影響原戰局。`)
      if(seek){
        const progress=seek.getAttribute('aria-valuetext')??timeText
        setInfo100(seek,`重播進度資訊：目前播到 ${progress||'開頭'}，拖曳後放開會跳到該時間，J／L 前後跳 10 秒，Shift+J／L 跳 60 秒；跳轉只改變播放位置，不能下命令。`)
      }
    }
  }
  if(multiplayerReplay100||commandGrid100){
    const replayInfoObserver=new MutationObserver(()=>syncReplayInfo100())
    if(multiplayerReplay100)replayInfoObserver.observe(multiplayerReplay100,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class']})
    if(commandGrid100){
      replayInfoObserver.observe(commandGrid100,{childList:true,characterData:true,subtree:true})
      commandGrid100.addEventListener('change',()=>window.setTimeout(syncReplayInfo100,0))
      commandGrid100.addEventListener('input',()=>window.setTimeout(syncReplayInfo100,0))
    }
    syncReplayInfo100()
    if(pauseHelp&&!pauseHelp.textContent?.includes('多人重播與重播播放資訊')){
      pauseHelp.textContent+='多人重播與重播播放資訊：戰場選單「下載多人戰局重播」停留時會寫目前狀態：房主直接下載，訪客向房主索取並接收檔案，等待與接收百分比期間請保持連線、不要重複按，下載的重播檔結束戰局後可從選單載入播放。重播播放時，暫停／繼續按鈕停留時會寫目前播放或暫停、播到哪裡與幾倍速，速度選單與進度條也會寫目前速度與進度；重播只是播放錄影，不能下命令。'
    }
  }
}

// 第 101 輪：選取面板名稱、明細與狀態條資訊正確化（只改
// main.ts，不新增按鈕）。原本左下選取面板的名稱與明細只有
// 畫面文字、沒有停留／朗讀說明，明細太長被截斷時看不到
// 全文；耐久條與訓練進度條也沒有進度數值說明（拆除與
// B-2 倒數條有），只看顏色猜不出剩幾成、訓練到哪裡；
// 未選取或多選時特寫區空白也沒寫原因。本輪補齊：名稱、
// 明細全文、特寫區與兩條狀態條同步目前狀態。全部本機
// 顯示文字，不改選取、命令、平衡與同步格式；上游版沒有
// 這些控制時自動略過，不影響原版畫面。
{
  const selectionPanel101=document.querySelector('.selection-panel')
  const selectionName101=document.getElementById('selection-name')
  const selectionDetail101=document.getElementById('selection-detail')
  const selectionBars101=document.getElementById('selection-bars')
  const selectionArt101=document.getElementById('selection-art')
  const setInfo101=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const barPercent101=(track:Element|null)=>{
    const fill=track?.querySelector('i') as HTMLElement|null
    const width=fill?Number.parseFloat(fill.style.width):Number.NaN
    return Number.isFinite(width)?Math.max(0,Math.min(100,Math.round(width))):null
  }
  const syncSelectionInfo101=()=>{
    const name=(selectionName101?.textContent??'').trim()
    const detail=(selectionDetail101?.textContent??'').trim()
    if(selectionName101){
      setInfo101(selectionName101,name==='未選取'||!name
        ?'選取名稱資訊：目前未選取任何單位或建築。左鍵點單位或建築選取，拖曳框選多個；選取後右鍵下令，下方會出現可用操作。'
        :name.startsWith('已選取')
          ?`選取名稱資訊：${name}${detail?`（${detail}）`:''}。右鍵一起下令；左鍵點單一單位改為只選它，觸控時可按「取消選取」清掉選取，已下達的命令照常執行。`
          :`選取名稱資訊：目前選取${name}${detail?`，${detail}`:''}。右鍵下令，左鍵點其他單位或建築換選，觸控時可按「取消選取」清掉選取，已下達的命令照常執行。`)
    }
    if(selectionDetail101&&detail){
      setInfo101(selectionDetail101,`選取明細資訊：${name&&name!=='未選取'?`${name}，`:''}${detail}。明細太長在面板被截斷時，停留或朗讀可看全文。`)
    }
    if(selectionArt101){
      const artLabel=selectionArt101.getAttribute('aria-label')
      if(artLabel&&!artLabel.startsWith('選取特寫資訊'))setInfo101(selectionArt101,`選取特寫資訊：${artLabel}，只是外觀特寫，點它不會下令；耐久與狀態看右邊名稱、明細與下方狀態條。`)
      else if(!artLabel)setInfo101(selectionArt101,name.startsWith('已選取')
        ?'選取特寫資訊：選取多個單位時特寫區不顯示單一外觀，組成看名稱與明細；左鍵點單一單位可看它的特寫。'
        :'選取特寫資訊：目前未選取，特寫區空白；左鍵點單位或建築後，這裡會顯示它的外觀特寫。')
    }
    if(selectionBars101){
      const healthTrack=selectionBars101.querySelector('.health-track')
      const healthPercent=barPercent101(healthTrack)
      if(healthTrack&&healthPercent!==null){
        const healthState=healthTrack.classList.contains('health-low')?'耐久危險（不超過四分之一），盡快撤退治療或維修':healthTrack.classList.contains('health-mid')?'耐久過半以下，注意受擊':healthPercent>=100?'耐久全滿':'耐久尚可'
        const healthText=`選取狀態條資訊：${name&&name!=='未選取'?`${name} `:'目前選取 '}耐久 ${healthPercent}%，${healthState}；精確耐久數字看上方明細。`
        healthTrack.setAttribute('role','progressbar');healthTrack.setAttribute('aria-valuemin','0');healthTrack.setAttribute('aria-valuemax','100');healthTrack.setAttribute('aria-valuenow',String(healthPercent))
        setInfo101(healthTrack,healthText)
      }
      const trainTrack=selectionBars101.querySelector('.train-track:not(.b2-mission-track)')
      const trainPercent=barPercent101(trainTrack)
      if(trainTrack&&trainPercent!==null){
        const trainText=`選取狀態條資訊：訓練進度 ${trainPercent}%，完成後單位會出現在建築旁或前往集合點；訓練中的兵種、剩餘秒數與佇列看上方明細，右鍵點訓練卡可取消佇列最後一名該兵種。`
        trainTrack.setAttribute('role','progressbar');trainTrack.setAttribute('aria-valuemin','0');trainTrack.setAttribute('aria-valuemax','100');trainTrack.setAttribute('aria-valuenow',String(trainPercent))
        setInfo101(trainTrack,trainText)
      }
    }
  }
  if(selectionPanel101){
    const selectionInfoObserver=new MutationObserver(()=>syncSelectionInfo101())
    selectionInfoObserver.observe(selectionPanel101,{childList:true,characterData:true,subtree:true})
    syncSelectionInfo101()
    if(pauseHelp&&!pauseHelp.textContent?.includes('選取面板與狀態條資訊')){
      pauseHelp.textContent+='選取面板與狀態條資訊：左下選取面板的名稱與明細停留時會寫目前選了什麼與明細全文（面板太小被截斷時也看得到），特寫區會寫未選取或多選時為什麼空白；耐久條與訓練進度條停留時會寫目前百分比，耐久不超過四分之一會提醒危險，訓練完成後單位出現在建築旁或前往集合點。'
    }
  }
}

// 第 102 輪：命令模式持續提示補齊（只改 main.ts，不新增按鈕）。
// 核打擊與教學攻擊移動納入既有 #hint 持續提示後，戰場選單操作
// 說明補上寫法。全部本機顯示文字，不改命令、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  if(pauseHelp&&!pauseHelp.textContent?.includes('命令模式資訊')){
    pauseHelp.textContent+='命令模式資訊：建造、巡邏、守衛、拆除、核打擊與教學攻擊移動開啟後，戰場上方提示會持續顯示目前模式、怎麼下令與怎麼取消，不會自己消失。核打擊模式資訊：左鍵點地面指定核彈爆心、右鍵只指定飛行航點，再按「取消核打擊」或 Esc 取消；教學攻擊移動資訊：右鍵點練習主城下令，步兵會沿路接戰，再按「指定攻擊移動」取消。'
  }
}

// 第 103 輪：短暫提示、聊天通知與即時戰況日誌資訊正確化
// （只改 main.ts，不新增按鈕）。原本畫面上的短暫提示（toast）
// 只有訊息本身、沒有停留說明：看不出幾秒後會消失、新的提示
// 會取代舊的、消失後去哪裡回看；聊天通知也只有訊息，看不出
// 約 5 秒自動消失、訊息仍留在聊天室；即時戰況日誌容器只有
// 固定朗讀名稱，看不出目前共幾條、未讀幾條、最新一條是什麼、
// 只保留最近 30 條。本輪補齊：三者同步目前狀態與後果。
// 短暫提示與聊天通知是即時朗讀區，只同步 title、不改
// aria-label，避免朗讀內容被說明蓋掉。全部本機顯示文字，
// 不改提示、聊天、日誌、平衡與同步格式；上游版沒有這些
// 控制時自動略過，不影響原版畫面。
{
  const toast103=document.getElementById('toast')
  const chatNotice103=document.getElementById('chat-notice')
  const chatNoticeCopy103=document.getElementById('chat-notice-copy')
  const battleLog103=document.getElementById('battle-message-log')
  const battleLogToggle103=document.getElementById('battle-log-toggle')
  const setTitle103=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setInfo103=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncNoticeInfo103=()=>{
    if(toast103){
      const message=(toast103.textContent??'').trim()
      if(message&&!toast103.classList.contains('hidden')){
        const seconds=Math.min(7000,2800+message.length*90)/1000
        const secondsText=Number.isInteger(seconds)?String(seconds):seconds.toFixed(1)
        setTitle103(toast103,`短暫提示資訊：${message}。這則提示約 ${secondsText} 秒後自動消失，新的提示會直接取代舊的；戰鬥中出現的提示會同時記錄在「即時戰況」日誌（保留最近 30 條），消失後可按「即時戰況」回看。`)
      }
    }
    if(chatNotice103&&chatNoticeCopy103){
      const copy=(chatNoticeCopy103.textContent??'').trim()
      if(copy&&!chatNotice103.classList.contains('hidden')){
        const text=`聊天通知資訊：${copy}。這則通知約 5 秒後自動消失，訊息仍留在聊天室不會消失；按「查看」開啟聊天室並標記已讀，按 × 只關掉這則提醒、未讀數不變。`
        setTitle103(chatNotice103,text)
        setTitle103(chatNoticeCopy103,text)
      }
    }
    if(battleLog103){
      const entries=Array.from(battleLog103.children)
      const firstText=(entries[0]?.textContent??'').trim()
      const empty=!entries.length||firstText.startsWith('尚無戰況訊息')
      const toggleText=(battleLogToggle103?.textContent??'').trim()
      const unreadMatch=toggleText.match(/（(\d+)）/)
      const unread=unreadMatch?Number(unreadMatch[1]):0
      const open=!battleLog103.classList.contains('hidden')
      setInfo103(battleLog103,empty
        ?'即時戰況日誌資訊：目前尚無戰況訊息。戰鬥中的操作提示、警報與聊天通知會依對局時間記錄在這裡，保留最近 30 條、最新在最上面；短暫提示消失後可在這裡回看。'
        :`即時戰況日誌資訊：目前${open?'展開':'收起'}，共 ${entries.length} 條${unread?`，未讀 ${unread} 條`:''}，最新一條：${firstText}。日誌保留最近 30 條、最新在最上面，含對局時間，連續相同訊息會合併計數；短暫提示消失後可在這裡回看，按「即時戰況」展開或收起。`)
    }
  }
  if(toast103||chatNotice103||battleLog103){
    const noticeInfoObserver=new MutationObserver(()=>syncNoticeInfo103())
    for(const el of [toast103,chatNotice103,battleLog103,battleLogToggle103]){
      if(el)noticeInfoObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['class','aria-expanded']})
    }
    syncNoticeInfo103()
    if(pauseHelp&&!pauseHelp.textContent?.includes('短暫提示與戰況日誌資訊')){
      pauseHelp.textContent+='短暫提示與戰況日誌資訊：畫面上的短暫提示停留時會寫這則提示約幾秒後自動消失、新的提示會取代舊的，戰鬥中的提示會同時記錄在「即時戰況」日誌，消失後可按「即時戰況」回看；聊天通知停留時會寫約 5 秒後自動消失、訊息仍留在聊天室，按「查看」標記已讀、按 × 只關提醒；即時戰況日誌停留時會寫目前共幾條、未讀幾條與最新一條，日誌保留最近 30 條、最新在最上面。'
    }
  }
}

// 第 104 輪：戰場畫布、標誌與面板標籤資訊正確化
// （只改 main.ts，不新增按鈕）。原本戰場畫布只有固定朗讀名稱
// 「南海爭霸戰場」，看不出目前是主畫面背景、戰鬥中、選單開啟
// 還是戰役結束，也沒寫戰場怎麼操作；上方「南海爭霸」標誌沒有
// 說明，看起來像可以點回主畫面；下方「目前選取」「戰況」兩個
// 面板標籤只有名稱，看不出面板裡看什麼；指令區沒有卡片時的
// 提示文字也沒有停留說明。本輪補齊：四者同步目前狀態與後果。
// 畫布只同步 aria-label、不設 title，避免滑鼠停在戰場上跳出
// 說明擋住操作。全部本機顯示文字，不改操作、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const world104=document.getElementById('world')
  const intro104=document.getElementById('intro')
  const pause104=document.getElementById('pause')
  const result104=document.getElementById('result')
  const bottomHud104=document.getElementById('bottom-hud')
  const mark104=document.querySelector('#top-hud .mark')
  const selectionLabel104=document.querySelector('.selection-panel .label')
  const infoLabel104=document.querySelector('.info-panel .label')
  const selectionName104=document.getElementById('selection-name')
  const eraLabel104=document.getElementById('era-label')
  const commandGrid104=document.getElementById('command-grid')
  const setInfo104=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const visible104=(el:Element|null)=>Boolean(el&&!el.classList.contains('hidden'))
  const syncCanvasInfo104=()=>{
    const selection=(selectionName104?.textContent??'').trim()
    const era=(eraLabel104?.textContent??'').trim()
    if(world104){
      const text=visible104(result104)
        ?'戰場畫布資訊：戰役已結束，結算畫面開啟中。看完結算後可再戰一局或返回主畫面，戰場本身不能再下令。'
        :visible104(pause104)
          ?'戰場畫布資訊：戰場選單開啟中，戰場在選單後面。關閉選單回到戰場；要離開本局用選單裡的投降、離開或返回主畫面。'
          :visible104(bottomHud104)
            ?`戰場畫布資訊：戰鬥進行中${era?`，目前是${era}`:''}${selection?`，${selection==='未選取'?'尚未選取單位或建築':`目前選取${selection}`}`:''}。左鍵選取、拖曳框選，右鍵下令移動／採集／攻擊，右鍵或中鍵拖曳平移視角，滾輪縮放，按 M 顯示或隱藏左下小地圖；對局時間與戰況看下方右邊戰況欄。`
            :visible104(intro104)
              ?'戰場畫布資訊：這是主畫面背景，還沒進入戰局。在主畫面選好勢力與模式後，單人按開始、真人對戰建立或加入房間，才會進入戰場下令。'
              :'戰場畫布資訊：南海爭霸戰場。進入戰局後左鍵選取、右鍵下令，右鍵或中鍵拖曳平移視角，滾輪縮放。'
      if(world104.getAttribute('aria-label')!==text)world104.setAttribute('aria-label',text)
    }
    setInfo104(mark104,'標誌資訊：這是「南海爭霸」標誌，只是名稱、不是按鈕，點它不會回主畫面也不會離開戰局。要開戰場選單按上方「選單」，要離開本局在選單裡選投降、離開或返回主畫面。')
    setInfo104(selectionLabel104,`目前選取標籤資訊：左下這一格看目前選了什麼${selection?`，現在是「${selection}」`:'，現在尚未選取'}。選取後這裡會出現特寫、名稱、明細與耐久條，行為按鈕（攻擊／防禦／巡邏／拆除）也在這一格；左鍵點單位或建築選取，拖曳框選多個。`)
    setInfo104(infoLabel104,`戰況標籤資訊：右下這一格看戰況${era?`，目前是${era}`:''}。這裡有時代、對局時間、目標與主城存活、目前看得到的敵軍，以及「即時戰況」日誌；敵方數字只算目前看得到的，不會洩漏迷霧裡的情報。`)
    if(commandGrid104){
      commandGrid104.querySelectorAll('.context-help').forEach(help=>{
        const copy=(help.textContent??'').trim()
        if(copy)setInfo104(help,`指令提示資訊：${copy}。這裡目前沒有指令卡片不是故障：建造要先選取拓荒者，訓練要先選取生產建築；時代／研究／市場是全隊指令，選什麼都看得到。`)
      })
    }
  }
  if(world104||mark104||selectionLabel104||infoLabel104||commandGrid104){
    const canvasInfoObserver=new MutationObserver(()=>syncCanvasInfo104())
    for(const el of [intro104,pause104,result104,bottomHud104]){
      if(el)canvasInfoObserver.observe(el,{attributes:true,attributeFilter:['class']})
    }
    for(const el of [selectionName104,eraLabel104]){
      if(el)canvasInfoObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    if(commandGrid104)canvasInfoObserver.observe(commandGrid104,{childList:true,subtree:true})
    syncCanvasInfo104()
    if(pauseHelp&&!pauseHelp.textContent?.includes('戰場畫布與面板標籤資訊')){
      pauseHelp.textContent+='戰場畫布與面板標籤資訊：戰場畫布的朗讀名稱會依目前是主畫面背景、戰鬥中、選單開啟或戰役結束寫明狀態與操作方式（左鍵選取、右鍵下令、拖曳平移、滾輪縮放），滑鼠停在戰場上不會跳出說明擋操作；上方「南海爭霸」標誌停留時會寫明它只是名稱、不是按鈕，點了不會回主畫面；下方「目前選取」與「戰況」標籤停留時會寫目前選了什麼、目前時代與各面板看什麼；指令區沒有卡片時的提示停留時會寫建造要先選拓荒者、訓練要先選生產建築。'
    }
  }
}

// 第 105 輪：主畫面共用線上對戰、主視覺與頁尾說明資訊正確化
// （只改 main.ts，不新增按鈕）。原本「⚔️ 線上對戰」只有固定
// 說明，看不出開啟後是載入共用房間、需要網路、這裡選的勢力
// 與稱呼不會帶過去；下方說明小字、開啟後的標題列與「回到我的
// 改進版」都沒有停留說明，看不出按下去會離開房間／戰局；主
// 視覺圖只有替代文字，看不出只是示意圖、點了沒作用；風雲錄
// 標題與戰績保留規則小字、主畫面頁尾模式說明也都沒有停留
// 說明，頁尾還看不出目前選的是哪種模式。本輪補齊：五者同步
// 目前狀態與後果。全部本機顯示文字，不改房間、邀請、平衡與
// 同步格式；上游版沒有共用線上對戰控制時自動略過，不影響
// 原版畫面。
{
  const sharedOpen105=document.getElementById('shared-online-open')
  const sharedNote105=document.querySelector('.shared-online-note')
  const sharedPanel105=document.getElementById('shared-online')
  const sharedBarTitle105=document.querySelector('.shared-online-bar strong')
  const sharedClose105=document.getElementById('shared-online-close')
  const sharedFrame105=document.getElementById('shared-online-frame')
  const heroImg105=document.querySelector('.intro-art img')
  const matchPanel105=document.querySelector('.public-match-panel')
  const matchRule105=matchPanel105?.querySelector(':scope > small')
  const historyHeading105=document.querySelector('.history-heading')
  const historyList105=document.getElementById('public-match-list')
  const introFoot105=document.querySelector('.intro-foot')
  const setInfo105=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const selectedText105=(id:string)=>{
    const select=document.getElementById(id) as HTMLSelectElement|null
    return select?.selectedOptions[0]?.textContent?.trim()??''
  }
  const syncIntroInfo105=()=>{
    const joinCode=location.hash.match(/#join=([A-Za-z0-9]+)/)?.[1]??''
    const sharedOpen=Boolean(sharedPanel105&&!sharedPanel105.classList.contains('hidden'))
    setInfo105(sharedOpen105,`共用線上對戰資訊：按這裡開啟共用線上對戰，房間只有一套，不管從哪個網站開啟公開邀請，兩邊都看得到、也能互相加入同一戰場。開啟後會在這個畫面裡載入共用對戰頁面，需要網路連線；這裡選的勢力與稱呼不會帶過去，進去後在那邊重新確認。${joinCode?`目前網址帶有房號 ${joinCode}，開啟後會自動填入，確認後按「加入房間」才會連線。`:''}單人對抗 AI 與實戰教學不用開這裡，在這個畫面就能玩。`)
    setInfo105(sharedNote105,'共用房間說明資訊：房間只有一套共用的，不分「我的房間／他的房間」。不管從哪個網站開啟公開邀請，兩邊的公開邀請清單都看得到同一筆，也能互相加入同一戰場；要玩真人對戰按上方「⚔️ 線上對戰」。')
    setInfo105(sharedBarTitle105,`共用線上對戰標題資訊：目前${sharedOpen?'已開啟共用線上對戰，畫面裡是共用房間頁面，公開邀請與房間和另一個網站是同一套':'尚未開啟共用線上對戰'}。在裡面建立或加入房間後，請保持這個畫面開啟；要離開按右邊「回到我的改進版」。`)
    setInfo105(sharedClose105,'回到改進版資訊：按這裡關閉共用線上對戰、回到這個改進版主畫面。如果正在房間裡等待或戰鬥中，按下去會離開那個房間／戰局並斷線，重新開啟是重新載入，不會自動回到剛才的房間；還想繼續玩就不要按。')
    if(sharedFrame105){
      const frameTitle=`南海爭霸線上對戰（共用房間）${joinCode?`，已帶入房號 ${joinCode}，確認後按「加入房間」才會連線`:''}；公開邀請與房間和另一個網站共用同一套`
      if(sharedFrame105.getAttribute('title')!==frameTitle)sharedFrame105.setAttribute('title',frameTitle)
    }
    if(heroImg105){
      const alt=(heroImg105.getAttribute('alt')??'').trim()
      setInfo105(heroImg105,`主視覺資訊：${alt||'南海爭霸主視覺'}。這只是主畫面示意圖，不是戰場畫面，點它不會開始遊戲；選好勢力與模式後，單人按「單人對抗 AI」，真人對戰按「⚔️ 線上對戰」。`)
    }
    const historyCount=historyList105?.querySelectorAll('.public-match-card').length??0
    setInfo105(historyHeading105,`風雲錄標題資訊：南海風雲錄顯示最近十場公開邀請戰績${historyCount?`，目前有 ${historyCount} 場`:'，目前沒有公開邀請戰績'}。只有公開邀請的對局、且參賽者提供可公開辨識名稱才會留下紀錄；清單會自動更新。`)
    if(matchRule105){
      const rule=(matchRule105.textContent??'').trim()
      if(rule)setInfo105(matchRule105,`公開戰績規則資訊：${rule}沒有提供名稱或匿名參賽就不留公開紀錄，不影響遊玩；城市顯示另外由下方同意勾選決定。`)
    }
    if(introFoot105){
      const foot=(introFoot105.textContent??'').trim()
      const map=selectedText105('map-choice')
      const matchSize=selectedText105('match-size')
      const difficulty=selectedText105('ai-difficulty')
      const teamMode=selectedText105('team-mode')
      setInfo105(introFoot105,`主畫面模式說明資訊：${foot}目前選擇：地圖「${map||'未選'}」、單人「${matchSize||'未選'}」、AI 難度「${difficulty||'未選'}」、多人隊伍「${teamMode||'未選'}」。單人與教學直接用這些設定開局；真人對戰的席位與隊伍在共用線上對戰的房間裡再確認。`)
    }
  }
  if(sharedOpen105||sharedNote105||sharedPanel105||heroImg105||historyHeading105||introFoot105){
    const introInfoObserver=new MutationObserver(()=>syncIntroInfo105())
    if(sharedPanel105)introInfoObserver.observe(sharedPanel105,{attributes:true,attributeFilter:['class']})
    if(historyList105)introInfoObserver.observe(historyList105,{childList:true})
    for(const id of ['map-choice','match-size','ai-difficulty','team-mode']){
      document.getElementById(id)?.addEventListener('change',syncIntroInfo105)
    }
    window.addEventListener('hashchange',syncIntroInfo105)
    syncIntroInfo105()
    if(pauseHelp&&!pauseHelp.textContent?.includes('主畫面共用對戰與說明資訊')){
      pauseHelp.textContent+='主畫面共用對戰與說明資訊：「⚔️ 線上對戰」停留時會寫明開啟後載入共用房間、需要網路、這裡選的勢力與稱呼不會帶過去，網址帶房號時會自動填入；下方說明會寫房間只有一套、不分我的房間／他的房間；開啟後的標題列會寫目前是否已開啟，「回到我的改進版」會寫明正在房間或戰鬥中按下去會離開並斷線、重新開啟不會自動回原房間；主視覺圖停留時會寫明只是示意圖、點了不會開始遊戲；風雲錄標題會寫目前有幾場戰績與保留規則；頁尾模式說明會同步目前選的地圖、單人模式、AI 難度與多人隊伍。'
    }
  }
}

// 第 106 輪：主畫面模式標籤與說明小字資訊正確化
// （只改 main.ts，不新增按鈕）。原本「戰場地圖／單人戰局／
// AI 難度／多人隊伍」四個標籤只有名稱，滑鼠停在標籤上沒有
// 說明，看不出目前選了哪個、這個選項影響單人還是真人房間、
// 改了何時生效；稱呼／公開邀戰／城市同意三個標籤、公開邀請
// 標題與下方小字、聲音小字、「步驟 1」標題也都沒有停留說明，
// 看不出目前狀態。本輪補齊：標籤與小字同步目前選擇與後果。
// 含控制項的標籤只同步 title、不改 aria-label，避免蓋掉控制項
// 本身的朗讀名稱。全部本機顯示文字，不改選項、房間、邀請、
// 平衡與同步格式；上游版沒有這些控制時自動略過。
{
  const setTitle106=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setInfo106=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const select106=(id:string)=>document.getElementById(id) as HTMLSelectElement|null
  const selected106=(id:string)=>select106(id)?.selectedOptions[0]?.textContent?.trim()??''
  const labelOf106=(id:string)=>select106(id)?.closest('label')
  const checked106=(id:string)=>(document.getElementById(id) as HTMLInputElement|null)?.checked===true
  const syncIntroLabelInfo106=()=>{
    setTitle106(labelOf106('map-choice'),`戰場地圖標籤資訊：目前選「${selected106('map-choice')||'海峽'}」。地圖用在單人對抗 AI 與你建立的真人房間；加入別人房間時用地圖由房主決定，這裡改了不會改變那個房間。選擇會存在這部裝置，下次開局沿用；開戰後不能中途換地圖。`)
    setTitle106(labelOf106('match-size'),`單人戰局標籤資訊：目前選「${selected106('match-size')||'1v1 對抗 AI'}」。這個選項只影響單人對抗 AI 的參戰方數，不影響真人房間的席位；選擇會存在這部裝置，下次開局沿用。`)
    setTitle106(labelOf106('ai-difficulty'),`AI 難度標籤資訊：目前選「${selected106('ai-difficulty')||'容易'}」。難度用在單人對抗 AI 與先玩 AI 等人應戰的戰局；真人房間空席補上的 AI 固定用標準難度，不受這裡影響。選擇會存在這部裝置，下次開局沿用。`)
    setTitle106(labelOf106('team-mode'),`多人隊伍標籤資訊：目前選「${selected106('team-mode')||'自由混戰'}」。隊伍模式用在你建立的真人房間，聯盟模式會自動調整房間席位；加入別人房間時由房主決定，這裡改了不會改變那個房間。選擇會存在這部裝置，下次開局沿用。`)
    const nickname=(document.getElementById('player-nickname') as HTMLInputElement|null)?.value.trim()??''
    setTitle106(document.querySelector('.nickname-choice'),nickname
      ?`主堡顯示名稱標籤資訊：目前稱呼「${nickname}」，會顯示在你的主城上，也是公開邀請清單上的顯示名稱；點標籤可回到輸入框修改。`
      :'主堡顯示名稱標籤資訊：目前未填稱呼，戰場上會顯示「玩家」，也不能公開邀戰；點標籤可回到輸入框填寫，最多 16 字。')
    setTitle106(document.querySelector('.public-invite-choice'),checked106('open-public-invite')
      ?'公開邀戰標籤資訊：目前已勾選，建立真人房間後會自動公開邀請約 30 分鐘，首頁清單會顯示房號與你的稱呼；點標籤可取消勾選，改成只有拿到房號的朋友能加入。'
      :'公開邀戰標籤資訊：目前未勾選，建立真人房間後邀請不會自動公開，只有拿到房號、加入連結或 QR Code 的朋友能加入；點標籤可勾選，之後建立房間會自動公開約 30 分鐘。')
    const openingNote=document.querySelector('.opening-choice small:not(#opening-choice-summary)')
    setInfo106(openingNote,`公開邀戰說明資訊：${(openingNote?.textContent??'').trim()}目前${checked106('open-public-invite')?'已勾選公開邀戰，建立房間後會自動公開':'未勾選公開邀戰，建立房間後不會自動公開'}${nickname?`，稱呼「${nickname}」會顯示在清單上`:'，而且尚未填稱呼，填了才能公開'}。`)
    const shareCity=document.getElementById('share-city') as HTMLInputElement|null
    setTitle106(document.querySelector('.share-city-choice'),shareCity?.disabled
      ?`城市同意標籤資訊：房間已建立，這一局的設定已送出，不能再改；目前${shareCity.checked?'已同意':'未同意'}在公開戰績顯示網路估算城市。`
      :`城市同意標籤資訊：目前${shareCity?.checked?'已同意':'未同意'}在公開戰績顯示網路估算城市（不讀 GPS、不顯示詳細地址）；建立房間前點標籤可切換，匿名參賽的對局不留公開紀錄。`)
    const musicOn=checked106('intro-music-enabled'),sfxOn=checked106('intro-sfx-enabled')
    const musicVol=(document.getElementById('intro-music-volume') as HTMLInputElement|null)?.value??''
    const sfxVol=(document.getElementById('intro-sfx-volume') as HTMLInputElement|null)?.value??''
    setInfo106(document.querySelector('.audio-local-note'),`聲音範圍資訊：這裡的音樂與音效設定只影響這部裝置，不會更改房間其他玩家的聲音。目前背景音樂${musicOn?`開啟（音量 ${musicVol}%）`:'關閉'}、戰鬥音效${sfxOn?`開啟（音量 ${sfxVol}%）`:'關閉'}；瀏覽器需要先點一次畫面才會開始播放。`)
    const introSound=document.getElementById('intro-sound')
    const soundNote=document.querySelector('.intro-audio small')
    setInfo106(soundNote,`試聽說明資訊：${(soundNote?.textContent??'').trim()}目前聲音${introSound?.getAttribute('aria-pressed')==='true'?'已啟用，再按上方按鈕可重新試聽':'尚未啟用，按上方按鈕試聽並啟用'}；試聽只在這部裝置播放，不會傳給房間裡的其他玩家。`)
    const inviteCount=document.querySelectorAll('#public-invite-list .public-invite-card').length
    setInfo106(document.querySelector('.public-invite-heading strong'),`公開邀請標題資訊：或從公開邀請加入，目前清單有 ${inviteCount} 場公開中的邀請。點邀請的「進房聊聊」先和房主聊天，再決定是否應戰；清單每 8 秒自動更新，房間開戰、房主離開或約 30 分鐘後會自動下架。`)
    const inviteNote=document.querySelector('#public-invites > small')
    setInfo106(inviteNote,`公開邀請更新資訊：${(inviteNote?.textContent??'').trim()}目前清單有 ${inviteCount} 場公開中的邀請${inviteCount?'':'，沒有邀請時可以自己建立房間並公開邀請，或輸入朋友的房號加入'}；重新整理不會離開你目前的房間，也不會取消應戰。`)
    const stageText=(document.getElementById('lobby-stage')?.textContent??'').trim()
    const roomCode=(document.getElementById('room-share-code')?.textContent??'').trim()
    setInfo106(document.querySelector('.network-heading'),`真人房間步驟資訊：步驟 1 · 建立或加入真人房間。${stageText||'目前還沒建立房間。'}${roomCode?`目前房間代碼 ${roomCode}，把房號、加入連結或 QR Code 傳給朋友，並保持這個頁面開啟。`:''}房間只有一套，公開邀請在兩個網站都看得到。`)
  }
  const intro106=document.getElementById('intro')
  if(intro106){
    for(const id of ['map-choice','match-size','ai-difficulty','team-mode','open-public-invite','share-city','intro-music-enabled','intro-sfx-enabled']){
      document.getElementById(id)?.addEventListener('change',syncIntroLabelInfo106)
    }
    for(const id of ['player-nickname','intro-music-volume','intro-sfx-volume']){
      document.getElementById(id)?.addEventListener('input',syncIntroLabelInfo106)
    }
    document.getElementById('intro-sound')?.addEventListener('click',()=>window.setTimeout(syncIntroLabelInfo106,0))
    const labelInfoObserver=new MutationObserver(()=>syncIntroLabelInfo106())
    const inviteList106=document.getElementById('public-invite-list')
    if(inviteList106)labelInfoObserver.observe(inviteList106,{childList:true})
    const lobbyStage106=document.getElementById('lobby-stage')
    if(lobbyStage106)labelInfoObserver.observe(lobbyStage106,{childList:true,characterData:true,subtree:true})
    const shareCode106=document.getElementById('room-share-code')
    if(shareCode106)labelInfoObserver.observe(shareCode106,{childList:true,characterData:true,subtree:true})
    const shareCity106=document.getElementById('share-city')
    if(shareCity106)labelInfoObserver.observe(shareCity106,{attributes:true,attributeFilter:['disabled']})
    syncIntroLabelInfo106()
    if(pauseHelp&&!pauseHelp.textContent?.includes('主畫面標籤與小字資訊')){
      pauseHelp.textContent+='主畫面標籤與小字資訊：「戰場地圖／單人戰局／AI 難度／多人隊伍」標籤停留時會寫目前選了哪個、影響單人還是真人房間（加入別人房間時地圖與隊伍由房主決定，真人房間補位 AI 固定標準難度）；稱呼、公開邀戰與城市同意標籤會寫目前狀態；公開邀請標題與下方小字會寫目前有幾場邀請；聲音小字會寫目前音樂與音效開關和音量、只影響這部裝置；「步驟 1」標題會同步目前房間階段與房號。'
    }
  }
}

// 第 107 輪：結算卡文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本戰役結束結算卡的模式小字、勝負標題、結算說明與結算數據
// 只有畫面文字、沒有停留／朗讀說明：小字看不出模式／地圖／方數／
// 核能規則各是什麼意思，標題看不出勝負判定方式，說明在再戰提議
// 進行中會被換成等待訊息、看不出目前是哪一種，數據多行也看不出
// 損失顯示「—」代表什麼、剩餘資源是不是分數。本輪補齊：四者同步
// 目前全文與判讀方式。全部本機顯示文字，不改結算、再戰、平衡與
// 同步格式；上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const result107=document.getElementById('result')
  const kicker107=document.getElementById('result-kicker')
  const title107=document.getElementById('result-title')
  const copy107=document.getElementById('result-copy')
  const stats107=document.getElementById('result-stats')
  const setInfo107=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const syncResultInfo107=()=>{
    const kicker=(kicker107?.textContent??'').trim()
    const title=(title107?.textContent??'').trim()
    const copy=(copy107?.textContent??'').trim()
    const stats=(stats107?.textContent??'').trim()
    if(kicker)setInfo107(kicker107,`結算模式資訊：${kicker}。這一行是本局的模式、地圖、參戰方數與核能時代規則是否開啟；核能規則關閉時本局不能升核能時代、蓋核電廠或生產 B-2。`)
    if(title)setInfo107(title107,`結算標題資訊：${title}。勝負以聯盟主城是否全倒判定：敵方聯盟主城全倒就是征服勝利，我方聯盟主城全倒（含投降使主城倒下）就是戰役失利，雙方主城同時倒下是戰役平手。戰役已結束，戰場不能再下令；要再玩按下方「再戰一局」，或按「返回主畫面」重新選擇設定。`)
    if(copy)setInfo107(copy107,`結算說明資訊：${copy}多人戰局提議再戰後，這段說明會換成等待確認的進度（全員同意才開新局，約 30 秒無人回覆提議自動取消），仍留在原房間；不想再戰可按「返回主畫面」。`)
    if(stats)setInfo107(stats107,`結算數據資訊：\n${stats}\n判讀方式：對局時間是本局進行多久；剩餘資源是結束時還沒用掉的存量、不是分數；存活單位與建築是結束時還在場上的數量；損失顯示「—」代表本局無法可靠追蹤、不估算，不是損失為零。`)
  }
  if(result107||kicker107||title107||copy107||stats107){
    const resultInfoObserver=new MutationObserver(()=>syncResultInfo107())
    if(result107)resultInfoObserver.observe(result107,{attributes:true,attributeFilter:['class']})
    for(const el of [kicker107,title107,copy107,stats107]){
      if(el)resultInfoObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    syncResultInfo107()
    if(pauseHelp&&!pauseHelp.textContent?.includes('結算卡文字資訊')){
      pauseHelp.textContent+='結算卡文字資訊：戰役結束結算卡的模式小字停留時會寫本局模式、地圖、參戰方數與核能規則；勝負標題會寫勝負以聯盟主城是否全倒判定（含投降與平手）；結算說明會同步目前全文，多人提議再戰後會換成等待確認進度；結算數據會同步全部數字，並寫明剩餘資源不是分數、損失顯示「—」是無法可靠追蹤不是損失為零。'
    }
  }
}

// 第 108 輪：戰場選單卡片文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本戰場選單的標題、操作說明段落、背景音樂／戰鬥音效標籤與
// 停戰標籤／狀態列只有畫面文字、沒有停留說明：標題看不出選單
// 目前開著還是關著、怎麼關；操作說明很長，看不出這段是全文
// 還是摘要；音量標籤看不出目前讀值；停戰狀態列文字會換，看不
// 出目前是哪一種。本輪補齊：標題同步開合狀態與關閉方式，操作
// 說明段落只加停留摘要（不改朗讀全文），音量標籤同步目前讀值
// （只加停留說明，不蓋掉控制項朗讀名稱），停戰標籤與狀態列
// 同步目前全文（狀態列保留 role=status 朗讀，只加停留說明）。
// 全部本機顯示文字，不改選單、聲音、停戰、平衡與同步格式；
// 上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const pause108=document.getElementById('pause')
  const pauseTitle108=document.querySelector('#pause .pause-card>h2')
  const pauseHelp108=document.querySelector('#pause .pause-card>p')
  const musicLabel108=document.querySelector('label[for="music-volume"]')
  const sfxLabel108=document.querySelector('label[for="sfx-volume"]')
  const ceasefireLabel108=document.querySelector('label[for="ceasefire-duration"]')
  const ceasefireStatus108=document.getElementById('ceasefire-status')
  const setTitle108=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const syncPauseCardInfo108=()=>{
    const open=Boolean(pause108&&!pause108.classList.contains('hidden'))
    if(pauseTitle108){
      const text=`戰場選單資訊：選單目前${open?'開啟中':'已關閉'}。下方依序是操作說明全文、背景音樂與戰鬥音效音量、存檔與重播、停戰提議（多人戰局才顯示）與投降／返回／離開按鈕，各按鈕停留時會寫明按下後果。關閉選單按 Esc 或下方「返回戰場」，只關選單、不會離開戰局。`
      setTitle108(pauseTitle108,text)
      if(pauseTitle108.getAttribute('aria-label')!==text)pauseTitle108.setAttribute('aria-label',text)
    }
    const helpText=(pauseHelp108?.textContent??'').trim()
    if(pauseHelp108&&helpText)setTitle108(pauseHelp108,`操作說明資訊：這段是完整操作說明（共約 ${helpText.length} 字），包含鏡頭移動、選取與下令、編隊、運輸船登船卸載、B-2 核打擊與各快捷鍵寫法；這裡只是停留摘要，說明全文就是畫面上這一段，不用另外開啟。`)
    const musicValue=(document.getElementById('music-volume-value')?.textContent??'').trim()
    if(musicLabel108)setTitle108(musicLabel108,`背景音樂標籤資訊：目前讀值${musicValue?`「${musicValue}」`:'尚未顯示'}。用右邊滑桿調整，只影響這部裝置；整體靜音或主畫面背景音樂開關關閉時，調高也聽不到，讀值旁會寫明原因。點標籤可回到滑桿調整。`)
    const sfxValue=(document.getElementById('sfx-volume-value')?.textContent??'').trim()
    if(sfxLabel108)setTitle108(sfxLabel108,`戰鬥音效標籤資訊：目前讀值${sfxValue?`「${sfxValue}」`:'尚未顯示'}。用右邊滑桿調整，只影響這部裝置；整體靜音或主畫面戰鬥音效開關關閉時，調高也聽不到，讀值旁會寫明原因。點標籤可回到滑桿調整。`)
    if(ceasefireLabel108)setTitle108(ceasefireLabel108,'停戰標籤資訊：右邊選單選提議停戰的長度（30 秒／1 分鐘／2 分鐘／5 分鐘），再按「提議停戰」送出；須全員同意才生效，有人婉拒或約 30 秒無人回覆，提議自動取消。點標籤可回到長度選單。')
    const ceasefireText=(ceasefireStatus108?.textContent??'').trim()
    if(ceasefireStatus108&&ceasefireText)setTitle108(ceasefireStatus108,`停戰狀態資訊：${ceasefireText}`)
  }
  if(pause108||pauseTitle108||pauseHelp108||musicLabel108||sfxLabel108||ceasefireLabel108||ceasefireStatus108){
    const pauseCardObserver=new MutationObserver(()=>syncPauseCardInfo108())
    if(pause108)pauseCardObserver.observe(pause108,{attributes:true,attributeFilter:['class']})
    for(const el of [pauseHelp108,document.getElementById('music-volume-value'),document.getElementById('sfx-volume-value'),ceasefireStatus108]){
      if(el)pauseCardObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    syncPauseCardInfo108()
    if(pauseHelp&&!pauseHelp.textContent?.includes('戰場選單卡片文字資訊')){
      pauseHelp.textContent+='戰場選單卡片文字資訊：選單標題停留時會寫選單目前開啟還是關閉、內容順序與關閉方式；操作說明段落停留時會寫這段是完整說明與約多少字（朗讀仍是全文）；背景音樂與戰鬥音效標籤會同步目前讀值；停戰標籤與狀態列會同步目前停戰狀態全文。'
    }
  }
}

// 第 109 輪：教學卡片文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本教學卡片的進度、步驟標題與說明段落只有畫面文字、沒有
// 停留說明：進度看不出共幾步、前幾步實作後幾步參考；標題看不
// 出這一步目前完成沒完成；說明段落文字會換（目標／目標完成／
// 參考說明含重點），看不出目前是哪一種。本輪補齊：進度同步
// 全文與教學組成，標題同步目前步驟與完成狀態，說明段落只加
// 停留說明同步全文與種類（不改朗讀全文），卡片同步面板開合
// 與內容順序。全部本機顯示文字，不改教學判定、平衡與同步
// 格式；上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const tutorialOverlay109=document.getElementById('tutorial-overlay')
  const tutorialCard109=document.querySelector('#tutorial-overlay .tutorial-card')
  const tutorialProgress109=document.getElementById('tutorial-progress')
  const tutorialTitle109=document.getElementById('tutorial-title')
  const tutorialCopy109=document.getElementById('tutorial-copy')
  const setTitle109=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel109=(el:Element|null,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const syncTutorialCardInfo109=()=>{
    const open=Boolean(tutorialOverlay109&&!tutorialOverlay109.classList.contains('hidden'))
    const progressText=(tutorialProgress109?.textContent??'').trim()
    const titleText=(tutorialTitle109?.textContent??'').trim()
    const copyText=(tutorialCopy109?.textContent??'').trim()
    const stepMatch=progressText.match(/實戰教學\s*(\d+)\s*\/\s*(\d+)/)
    const stepNow=stepMatch?Number(stepMatch[1]):0
    const stepTotal=stepMatch?Number(stepMatch[2]):0
    const reference=progressText.includes('參考說明')
    const done=progressText.includes('已完成')
    if(tutorialProgress109&&progressText){
      const text=`教學進度資訊：${progressText}。實戰教學共 ${stepTotal||11} 步，前 6 步在練習戰場實作、完成目標才能下一步，後 5 步是參考說明、讀完即可下一步；練習敵軍不會主動攻擊。`
      setTitle109(tutorialProgress109,text)
      setLabel109(tutorialProgress109,text)
    }
    if(tutorialTitle109&&titleText){
      const state=reference?'這一步是參考說明，讀完按「下一步」即可':done?'這一步目標已完成，按「下一步」前往下一步':stepNow&&stepNow<=6?'這一步還沒完成，先照下方說明完成目標，完成後「下一步」才能按':'這一步的目標寫在下方說明'
      const text=`教學標題資訊：目前第 ${stepNow||'？'}／${stepTotal||11} 步「${titleText}」。${state}；按「上一步」可回去重練，「結束教學」留在目前練習戰場。`
      setTitle109(tutorialTitle109,text)
      setLabel109(tutorialTitle109,text)
    }
    if(tutorialCopy109&&copyText){
      const kind=copyText.startsWith('目標完成')?'這段現在是目標完成訊息，完成後「下一步」才能按':copyText.includes('重點：')?'這段是參考說明，下方「重點：」是這一步要記住的一句話，讀完按「下一步」即可':copyText.startsWith('目標：')?'這段現在是要完成的目標，照著做，完成後這段會換成目標完成訊息':'這段是這一步的說明全文'
      setTitle109(tutorialCopy109,`教學說明資訊：${copyText}（${kind}；這裡只是停留說明，說明全文就是畫面上這一段。）`)
    }
    if(tutorialCard109){
      const text=`教學卡片資訊：教學面板目前${open?'開啟中':'已關閉'}${titleText?`，目前步驟「${titleText}」`:''}。卡片依序是進度、步驟標題、說明與上一步／下一步／結束教學按鈕，各按鈕停留時會寫明按下後果；教學進行中仍可操作下方戰場。`
      setTitle109(tutorialCard109,text)
    }
  }
  if(tutorialOverlay109||tutorialProgress109||tutorialTitle109||tutorialCopy109){
    const tutorialCardObserver=new MutationObserver(()=>syncTutorialCardInfo109())
    if(tutorialOverlay109)tutorialCardObserver.observe(tutorialOverlay109,{attributes:true,attributeFilter:['class']})
    for(const el of [tutorialProgress109,tutorialTitle109,tutorialCopy109]){
      if(el)tutorialCardObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    syncTutorialCardInfo109()
    if(pauseHelp&&!pauseHelp.textContent?.includes('教學卡片文字資訊')){
      pauseHelp.textContent+='教學卡片文字資訊：教學進度停留時會寫共幾步、前幾步實作後幾步參考；步驟標題會同步目前第幾步與完成沒完成；說明段落停留時會同步全文，並寫明目前是目標、目標完成訊息還是含重點的參考說明（朗讀仍是全文）。'
    }
  }
}

// 第 110 輪：聖誕驚喜卡片文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本聖誕驚喜卡片的小標、標題、說明段落、場景圖、抵達標籤、
// 禮物清單、祝福信與底部訊息只有畫面文字、沒有停留說明：看不
// 出這只是 12 月節日彩蛋、不給兵力資源；標題看不出驚喜目前開
// 著還是關著、禮物拆了沒；場景圖點了會不會怎樣、禮物清單三項
// 是不是真的補給，也看不出來。本輪補齊：小標同步全文與出現時
// 機，標題同步開合與拆禮物狀態，說明段落只加停留說明同步全文
// （不改朗讀全文），場景圖同步替代文字全文並寫明點了不會開始
// 遊戲，抵達標籤與禮物清單逐項同步並寫明只是祝福文字，祝福信
// 與底部訊息同步全文與拆開狀態，卡片同步開合、內容順序與關閉
// 方式。全部本機顯示文字，不改彩蛋判定、平衡與同步格式；上游
// 版沒有這些控制時自動略過，不影響原版畫面。
{
  const christmas110=document.getElementById('christmas-surprise')
  const christmasCard110=document.querySelector('#christmas-surprise .christmas-card')
  const christmasKicker110=document.querySelector('#christmas-surprise .christmas-kicker')
  const christmasTitle110=document.getElementById('christmas-title')
  const christmasCopy110=document.getElementById('christmas-copy')
  const christmasScene110=document.querySelector('#christmas-surprise .christmas-scene')
  const christmasChip110=document.querySelector('#christmas-surprise .christmas-arrival-chip')
  const christmasGiftItems110=Array.from(document.querySelectorAll('#christmas-surprise .christmas-gift-list>div'))
  const christmasGiftNote110=document.getElementById('christmas-gift-note')
  const christmasMessage110=document.querySelector('#christmas-surprise .christmas-message')
  const setTitle110=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel110=(el:Element|null,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const syncChristmasCardInfo110=()=>{
    const open=Boolean(christmas110&&!christmas110.classList.contains('hidden'))
    const giftOpened=Boolean(christmasGiftNote110&&!christmasGiftNote110.classList.contains('hidden'))
    const kickerText=(christmasKicker110?.textContent??'').trim()
    const titleText=(christmasTitle110?.textContent??'').trim()
    const copyText=(christmasCopy110?.textContent??'').trim()
    if(christmasKicker110&&kickerText){
      const text=`聖誕小標資訊：${kickerText}。這是 12 月（台灣時間）才出現的節日彩蛋，只是祝福，不會給額外兵力或資源，也不會影響房間、邀請與戰局。`
      setTitle110(christmasKicker110,text)
      setLabel110(christmasKicker110,text)
    }
    if(christmasTitle110&&titleText){
      const text=`聖誕標題資訊：${titleText}驚喜目前${open?'開啟中':'已關閉'}，禮物${giftOpened?'已拆開，祝福信在下方':'還沒拆開，按下方「打開船上的禮物」可看祝福信'}。關閉方式：按 Esc、右上角「×」、下方「收下祝福，返回大廳」，或點卡片外空白處；關閉只回主畫面，不會開始遊戲。`
      setTitle110(christmasTitle110,text)
      setLabel110(christmasTitle110,text)
    }
    if(christmasCopy110&&copyText)setTitle110(christmasCopy110,`聖誕說明資訊：${copyText}（這裡只是停留說明，說明全文就是畫面上這一段。）`)
    if(christmasScene110){
      const alt=(christmasScene110.getAttribute('alt')??'').trim()
      if(alt)setTitle110(christmasScene110,`聖誕場景圖資訊：${alt}。這只是節日示意圖，點了不會開始遊戲，也不會給補給；要回主畫面按下方「收下祝福，返回大廳」。`)
    }
    const chipText=(christmasChip110?.textContent??'').trim()
    if(christmasChip110&&chipText){
      const text=`聖誕抵達標籤資訊：${chipText}。這是場景圖上的裝飾標籤，不是真的補給抵達戰場，不會增加兵力或資源。`
      setTitle110(christmasChip110,text)
      setLabel110(christmasChip110,text)
    }
    for(const item of christmasGiftItems110){
      const itemText=(item.textContent??'').replace(/\s+/g,' ').trim()
      if(itemText)setTitle110(item,`聖誕禮物清單資訊：${itemText}。這三項都只是節日祝福文字，不是真的補給，點了不會領取任何兵力或資源。`)
    }
    const noteText=(christmasGiftNote110?.textContent??'').replace(/\s+/g,' ').trim()
    if(christmasGiftNote110&&noteText)setTitle110(christmasGiftNote110,`聖誕祝福信資訊：${noteText}（祝福信目前${giftOpened?'已拆開顯示':'還沒拆開，按「打開船上的禮物」才會顯示'}；只是祝福文字，不給兵力或資源。）`)
    const messageText=(christmasMessage110?.textContent??'').trim()
    if(christmasMessage110&&messageText){
      const text=`聖誕訊息資訊：${messageText}看完按下方「收下祝福，返回大廳」回主畫面，勢力、稱呼與房間設定都不會被改掉。`
      setTitle110(christmasMessage110,text)
      setLabel110(christmasMessage110,text)
    }
    if(christmasCard110)setTitle110(christmasCard110,`聖誕卡片資訊：聖誕驚喜目前${open?'開啟中':'已關閉'}，禮物${giftOpened?'已拆開':'還沒拆開'}。卡片依序是小標、標題、說明、場景圖、禮物清單、拆禮物按鈕與收下祝福按鈕，各按鈕停留時會寫明按下後果；按 Esc、右上角「×」或點卡片外空白處也可關閉。`)
  }
  if(christmas110||christmasTitle110||christmasCopy110){
    const christmasCardObserver=new MutationObserver(()=>syncChristmasCardInfo110())
    if(christmas110)christmasCardObserver.observe(christmas110,{attributes:true,attributeFilter:['class']})
    if(christmasGiftNote110)christmasCardObserver.observe(christmasGiftNote110,{attributes:true,attributeFilter:['class']})
    for(const el of [christmasKicker110,christmasTitle110,christmasCopy110,christmasChip110,christmasGiftNote110,christmasMessage110]){
      if(el)christmasCardObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    syncChristmasCardInfo110()
    if(pauseHelp&&!pauseHelp.textContent?.includes('聖誕驚喜卡片文字資訊')){
      pauseHelp.textContent+='聖誕驚喜卡片文字資訊：12 月主畫面聖誕驚喜的小標停留時會寫這只是節日彩蛋、不給兵力資源；標題會同步驚喜開合與禮物拆了沒；說明段落停留時會同步全文（朗讀仍是全文）；場景圖會同步替代文字並寫明點了不會開始遊戲；抵達標籤與禮物清單會寫明只是祝福文字、不是真的補給。'
    }
  }
}

// 第 111 輪：對話框卡片文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本整備／斷線等待、再戰提議、停戰提議與應邀挑戰四個對話框
// 的標題與說明段落只有畫面文字、沒有停留說明（前幾輪只補了
// 按鈕與明細）：標題看不出對話框目前開著還是關著、要怎麼決定；
// 說明段落文字會隨狀態換，看不出目前是哪一種、決定後會怎樣。
// 本輪補齊：四者標題同步開合與決定方式，說明段落只加停留說明
// 同步全文（不改 role=status 朗讀全文），應邀挑戰小標與公平
// 說明同步後果。全部本機顯示文字，不改提議、投票、平衡與同步
// 格式；上游版沒有這些控制時自動略過，不影響原版畫面。
{
  const battleGate111=document.getElementById('battle-gate')
  const battleGateTitle111=document.getElementById('battle-gate-title')
  const battleGateCopy111=document.getElementById('battle-gate-copy')
  const battleGateDetail111=document.getElementById('battle-gate-detail')
  const rematch111=document.getElementById('rematch-prompt')
  const rematchTitle111=document.querySelector('#rematch-prompt h2')
  const rematchCopy111=document.getElementById('rematch-copy')
  const ceasefire111=document.getElementById('ceasefire-prompt')
  const ceasefireTitle111=document.querySelector('#ceasefire-prompt h2')
  const ceasefireCopy111=document.getElementById('ceasefire-copy')
  const challenge111=document.getElementById('challenge-prompt')
  const challengeKicker111=document.querySelector('#challenge-prompt .challenge-card>span')
  const challengeTitle111=document.getElementById('challenge-title')
  const challengeCopy111=document.getElementById('challenge-copy')
  const challengeFair111=document.querySelector('#challenge-prompt .challenge-card>p:not(#challenge-copy)')
  const setTitle111=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel111=(el:Element|null,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const open111=(el:Element|null)=>Boolean(el&&!el.classList.contains('hidden'))
  const syncDialogCardInfo111=()=>{
    const gateTitleText=(battleGateTitle111?.textContent??'').trim()
    if(battleGateTitle111&&gateTitleText){
      const text=`整備對話框資訊：${gateTitleText}。這個對話框目前${open111(battleGate111)?'開啟中，戰局保持暫停或整備中，不能下令':'已關閉'}；下方說明會寫目前狀態與已等待時間。等待戰友歸隊或重新連線可繼續本局，「結束本局」兩顆按鈕按下後會先確認，不會誤按就離開。`
      setTitle111(battleGateTitle111,text)
      setLabel111(battleGateTitle111,text)
    }
    const gateCopyText=(battleGateCopy111?.textContent??'').trim()
    if(battleGateCopy111&&gateCopyText)setTitle111(battleGateCopy111,`整備說明資訊：${gateCopyText}（這段會隨整備、斷線、逾時或房間結束自動更新；等待期間請保持此頁開啟，不要關閉。）`)
    const gateDetailText=(battleGateDetail111?.textContent??'').trim()
    if(battleGateDetail111&&gateDetailText)setTitle111(battleGateDetail111,`整備明細資訊：${gateDetailText}（已等待與席位保留秒數會每秒更新；逾時後空席由 AI 接手，房間結束則無法重返本局，也不會把中斷算作你的戰敗。）`)
    const rematchTitleText=(rematchTitle111?.textContent??'').trim()
    if(rematchTitle111&&rematchTitleText){
      const text=`再戰對話框資訊：${rematchTitleText}。這個對話框目前${open111(rematch111)?'開啟中，正在等你決定是否同意再戰':'已關閉'}；同意後仍須所有真人席位都同意才會在原房間開新局，約 30 秒無人回覆提議自動取消。婉拒會立即取消提議，全員仍留在原房間，可重新提議。`
      setTitle111(rematchTitle111,text)
      setLabel111(rematchTitle111,text)
    }
    const rematchCopyText=(rematchCopy111?.textContent??'').trim()
    if(rematchCopy111&&rematchCopyText)setTitle111(rematchCopy111,`再戰說明資訊：${rematchCopyText}（這段會隨誰已同意、還在等誰自動更新；全員同意才開新局，不會改由 AI 代打離線席位。）`)
    const ceasefireTitleText=(ceasefireTitle111?.textContent??'').trim()
    if(ceasefireTitle111&&ceasefireTitleText){
      const text=`停戰對話框資訊：${ceasefireTitleText}。這個對話框目前${open111(ceasefire111)?'開啟中，正在等你決定是否同意停戰':'已關閉'}；同意後仍須所有真人席位都同意才生效，約 30 秒無人回覆提議自動取消。停戰期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天；婉拒會立即取消提議，戰局照常進行。`
      setTitle111(ceasefireTitle111,text)
      setLabel111(ceasefireTitle111,text)
    }
    const ceasefireCopyText=(ceasefireCopy111?.textContent??'').trim()
    if(ceasefireCopy111&&ceasefireCopyText)setTitle111(ceasefireCopy111,`停戰說明資訊：${ceasefireCopyText}（這段會寫提議者、停戰長度與同意進度；全員同意才生效，到時自動恢復交戰。）`)
    const challengeKickerText=(challengeKicker111?.textContent??'').trim()
    if(challengeKicker111&&challengeKickerText){
      const text=`應邀挑戰資訊：${challengeKickerText}。有人從公開邀請加入你的等待房間，正在等你決定是否應戰；對方還沒加入目前這場 AI 戰局，也還沒佔正式對戰席位。`
      setTitle111(challengeKicker111,text)
      setLabel111(challengeKicker111,text)
    }
    const challengeTitleText=(challengeTitle111?.textContent??'').trim()
    if(challengeTitle111&&challengeTitleText){
      const text=`應邀挑戰資訊：${challengeTitleText}。這個對話框目前${open111(challenge111)?'開啟中，對話框開啟時 AI 戰局不會暫停，請儘快決定':'已關閉'}；應戰會結束目前 AI 戰局（未儲存進度遺失）並重新開始公平 1 對 1，婉拒會繼續 AI 戰局、公開邀請保持開啟，但應邀玩家會被請離。`
      setTitle111(challengeTitle111,text)
      setLabel111(challengeTitle111,text)
    }
    const challengeCopyText=(challengeCopy111?.textContent??'').trim()
    if(challengeCopy111&&challengeCopyText)setTitle111(challengeCopy111,`應邀挑戰資訊：${challengeCopyText}（這裡只是停留說明，說明全文就是畫面上這一段。）`)
    const challengeFairText=(challengeFair111?.textContent??'').trim()
    if(challengeFair111&&challengeFairText)setTitle111(challengeFair111,`應邀挑戰資訊：${challengeFairText}（為了公平，應戰不是讓對方加入打到一半的 AI 戰局，而是雙方從全新 1 對 1 開始。）`)
  }
  if(battleGate111||rematch111||ceasefire111||challenge111){
    const dialogCardObserver=new MutationObserver(()=>syncDialogCardInfo111())
    for(const el of [battleGate111,rematch111,ceasefire111,challenge111]){
      if(el)dialogCardObserver.observe(el,{attributes:true,attributeFilter:['class']})
    }
    for(const el of [battleGateTitle111,battleGateCopy111,battleGateDetail111,rematchTitle111,rematchCopy111,ceasefireTitle111,ceasefireCopy111,challengeKicker111,challengeTitle111,challengeCopy111,challengeFair111]){
      if(el)dialogCardObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    syncDialogCardInfo111()
    if(pauseHelp&&!pauseHelp.textContent?.includes('對話框卡片文字資訊')){
      pauseHelp.textContent+='對話框卡片文字資訊：整備／斷線等待、再戰提議、停戰提議與應邀挑戰四個對話框的標題停留時會同步目前開著還是關著與決定方式；說明段落停留時會同步全文（朗讀仍是全文），寫明目前狀態、同意後還須全員同意與約 30 秒無人回覆自動取消等規則；應邀挑戰小標與公平說明會寫明對方還沒加入目前 AI 戰局、應戰是重新開始公平 1 對 1。'
    }
  }
}

// 第 112 輪：警報橫幅標題與分享說明小字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本空襲／核彈／停戰三個橫幅的標題、房間分享區的步驟標題與
// 分享方式小字、公開邀戰下方小字只有畫面文字、沒有停留說明：
// 橫幅標題看不出目前顯示中還是已結束、看到要怎麼應對；分享
// 小字看不出目前房號與邀請公開狀態。本輪補齊：三橫幅標題同步
// 開合與應對方式，停戰倒數只加停留說明同步全文（不改
// role=status 朗讀），分享步驟與小字同步目前房號與公開狀態，
// 公開邀戰小字同步稱呼與公開狀態。全部本機顯示文字，不改
// 警報、停戰、房間、邀請、平衡與同步格式；上游版沒有這些
// 控制時自動略過，不影響原版畫面。
{
  const airRaidBanner112=document.getElementById('air-raid-banner')
  const airRaidTitle112=airRaidBanner112?.querySelector('strong')
  const nuclearBanner112=document.getElementById('nuclear-warning-banner')
  const nuclearTitle112=nuclearBanner112?.querySelector('strong')
  const ceasefireBanner112=document.getElementById('ceasefire-banner')
  const ceasefireTitle112=ceasefireBanner112?.querySelector('strong')
  const ceasefireCopy112=ceasefireBanner112?.querySelector('span')
  const roomShare112=document.getElementById('room-share')
  const roomShareStep112=roomShare112?.querySelector(':scope > span')
  const roomShareNote112=roomShare112?.querySelector(':scope > small')
  const roomShareCode112=document.getElementById('room-share-code')
  const inviteVisibility112=document.getElementById('invite-visibility')
  const openingNote112=document.querySelector('.opening-choice > small:not(#opening-choice-summary)')
  const setTitle112=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel112=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const open112=(el:Element|null|undefined)=>Boolean(el&&!el.classList.contains('hidden'))
  const syncBannerShareInfo112=()=>{
    if(airRaidTitle112){
      const text=`空襲警報資訊：空襲警報橫幅目前${open112(airRaidBanner112)?'顯示中，附近有敵方轟炸機威脅':'未顯示'}。右邊文字會寫最近威脅與疏散指引；看到時先把拓荒者與部隊疏散進防空洞，或用防空單位攔截，威脅離開後橫幅會自動消失，不用按任何按鈕關閉。`
      setTitle112(airRaidTitle112,text)
      setLabel112(airRaidTitle112,text)
    }
    if(nuclearTitle112){
      const text=`核彈警報資訊：核彈來襲橫幅目前${open112(nuclearBanner112)?'顯示中，敵方 B-2 正在接近或已進入投彈倒數':'未顯示'}。右邊文字會寫致命半徑內我方單位與建築風險；按右邊「定位」可把畫面移到落點，儘快把部隊拉出致命半徑，防空洞擋不住核爆。威脅解除後橫幅會自動消失。`
      setTitle112(nuclearTitle112,text)
      setLabel112(nuclearTitle112,text)
    }
    if(ceasefireTitle112){
      const text=`停戰橫幅資訊：停戰橫幅目前${open112(ceasefireBanner112)?'顯示中，停戰正在生效':'未顯示'}。停戰期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天；右邊文字會寫剩餘時間，到時自動恢復交戰，不用按任何按鈕。`
      setTitle112(ceasefireTitle112,text)
      setLabel112(ceasefireTitle112,text)
    }
    const ceasefireCopyText=(ceasefireCopy112?.textContent??'').trim()
    if(ceasefireCopy112&&ceasefireCopyText)setTitle112(ceasefireCopy112,`停戰倒數資訊：${ceasefireCopyText}（剩餘秒數會每秒更新；到時自動恢復交戰，停戰期間可移動、採集、生產與聊天。）`)
    const roomCode=(roomShareCode112?.textContent??'').trim()
    const visibilityText=(inviteVisibility112?.textContent??'').trim()
    if(roomShareStep112){
      const text=`分享步驟資訊：步驟 2 · 分享房號。${roomCode?`目前房間代碼 ${roomCode}，把這組代碼、加入連結或 QR Code 傳給朋友，朋友確認後按「加入房間」才會連線。`:'目前還沒建立房間，建立後這裡會顯示 6 碼房間代碼。'}${visibilityText?`目前邀請狀態：${visibilityText}`:''}分享期間請保持這個頁面開啟，房主離開房間就會結束。`
      setTitle112(roomShareStep112,text)
      setLabel112(roomShareStep112,text)
    }
    const shareNoteText=(roomShareNote112?.textContent??'').trim()
    if(roomShareNote112&&shareNoteText)setTitle112(roomShareNote112,`分享方式資訊：${shareNoteText}（目前${roomCode?`房間代碼 ${roomCode}`:'尚未建立房間'}${visibilityText?`，${visibilityText}`:''}這裡只是停留說明，說明全文就是畫面上這一段。）`)
    const openingNoteText=(openingNote112?.textContent??'').trim()
    if(openingNote112&&openingNoteText){
      const nickname=(document.getElementById('player-nickname') as HTMLInputElement|null)?.value.trim()??''
      const publicChecked=(document.getElementById('open-public-invite') as HTMLInputElement|null)?.checked??false
      setTitle112(openingNote112,`公開邀戰小字資訊：${openingNoteText}目前${nickname?`稱呼「${nickname}」`:'尚未填稱呼，填了才能公開邀戰'}，公開邀戰${publicChecked?'已勾選，建立房間後會自動公開約 30 分鐘':'未勾選，建立房間後只有拿到房號的朋友能加入'}。`)
    }
  }
  if(airRaidBanner112||nuclearBanner112||ceasefireBanner112||roomShare112||openingNote112){
    const bannerShareObserver=new MutationObserver(()=>syncBannerShareInfo112())
    for(const el of [airRaidBanner112,nuclearBanner112,ceasefireBanner112,roomShare112]){
      if(el)bannerShareObserver.observe(el,{attributes:true,attributeFilter:['class']})
    }
    for(const el of [ceasefireCopy112,roomShareCode112,inviteVisibility112,openingNote112]){
      if(el)bannerShareObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    for(const id of ['player-nickname','open-public-invite']){
      document.getElementById(id)?.addEventListener('input',()=>window.setTimeout(syncBannerShareInfo112,0))
      document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncBannerShareInfo112,0))
    }
    syncBannerShareInfo112()
    if(pauseHelp&&!pauseHelp.textContent?.includes('警報橫幅標題與分享說明小字資訊')){
      pauseHelp.textContent+='警報橫幅標題與分享說明小字資訊：空襲、核彈與停戰三個橫幅的標題停留時會同步目前顯示中還是未顯示與應對方式（疏散進防空洞、拉出致命半徑、停戰期間可移動採集生產聊天）；停戰倒數停留時會同步全文（朗讀仍是全文）；房間分享區步驟標題與分享方式小字會同步目前房號與邀請公開狀態；公開邀戰下方小字會同步目前稱呼與勾選狀態。'
    }
  }
}

// 第 113 輪：載入畫面與警報說明文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本開機載入與戰場集結兩個載入畫面的標題、進度條、進度文字、
// 狀態小字與「重新集結」按鈕只有畫面文字、沒有停留說明：看不出
// 目前顯示中還是已完成、進度到幾成、失敗時按鈕能不能按；空襲與
// 核彈橫幅右邊的說明文字、房間分享區的邀請公開狀態文字也沒有停留
// 說明（前幾輪只補了橫幅標題與分享步驟）。本輪補齊：載入畫面各
// 文字同步顯示狀態、進度百分比與目前全文，警報說明同步全文與應對
// 方式，邀請公開狀態同步目前房號與公開後果。全部本機顯示文字，
// 不改載入順序、警報、房間、邀請、平衡與同步格式；上游版沒有
// 這些控制時自動略過，不影響原版畫面。
{
  const bootLoading113=document.getElementById('boot-loading')
  const artLoading113=document.getElementById('art-loading')
  const airRaidCopy113=document.getElementById('air-raid-copy')
  const nuclearCopy113=document.getElementById('nuclear-warning-copy')
  const inviteVisibility113=document.getElementById('invite-visibility')
  const setTitle113=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel113=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const loadingVisible113=(el:Element|null|undefined)=>Boolean(el&&!el.hasAttribute('hidden')&&!el.classList.contains('hidden'))
  const syncLoading113=(root:Element|null|undefined,name:string)=>{
    if(!root)return
    const visible=loadingVisible113(root)
    const heading=root.querySelector('strong')
    const progress=root.querySelector('progress') as HTMLProgressElement|null
    const output=root.querySelector('output')
    const status=root.querySelector('small')
    const retry=root.querySelector('button') as HTMLButtonElement|null
    const outputText=(output?.textContent??'').trim()
    const statusText=(status?.textContent??'').trim()
    const percent=progress&&progress.max>0?Math.round(progress.value/progress.max*100):0
    if(heading){
      const text=`載入畫面資訊：${name}目前${visible?'顯示中，正在載入圖片與戰場素材':'未顯示，載入已完成或尚未開始'}。${outputText?`目前進度：${outputText}。`:''}載入完成後會自動進入畫面，不用按任何按鈕；等待太久時下方小字會寫已等待秒數，單張圖片最多等待約 20 秒。`
      setTitle113(heading,text)
      setLabel113(heading,text)
    }
    if(progress)setTitle113(progress,`載入進度資訊：${name}進度約 ${percent}%${outputText?`（${outputText}）`:''}。進度到 99% 後還要等最後素材就緒才會進入畫面；載入失敗時會停在 99% 並顯示「重新集結」按鈕。`)
    if(output&&outputText)setTitle113(output,`載入進度資訊：${outputText}（${name}目前${visible?'顯示中':'未顯示'}，進度約 ${percent}%；百分比與張數會隨載入即時更新。）`)
    if(status&&statusText)setTitle113(status,`載入狀態資訊：${statusText}（這段是${name}的狀態說明，會隨載入、等待太久或失敗自動更新；失敗時先確認連線，再按「重新集結」重試。）`)
    if(retry){
      const retryVisible=!retry.hidden&&!retry.classList.contains('hidden')
      const detail=(retry.getAttribute('title')??'').trim()
      const text=`重新集結資訊：「重新集結」按鈕目前${retryVisible?'可以按，代表有圖片載入失敗，按下去會重新嘗試載入失敗的圖片，不會清掉你的設定或存檔':'未顯示，代表載入正常進行中或已完成，不需要按'}。${retryVisible&&detail&&!detail.includes('重新集結資訊')?`（${detail}）`:''}`
      setTitle113(retry,text)
      setLabel113(retry,text)
    }
  }
  const syncLoadingAlertInfo113=()=>{
    syncLoading113(bootLoading113,'開機載入畫面')
    syncLoading113(artLoading113,'戰場集結畫面')
    const airText=(airRaidCopy113?.textContent??'').trim()
    if(airRaidCopy113&&airText)setTitle113(airRaidCopy113,`空襲說明資訊：${airText}。先把拓荒者疏散進防空洞或用防空單位攔截，威脅離開後警報會自動解除；按空白鍵可跳到警報位置。`)
    const nuclearText=(nuclearCopy113?.textContent??'').trim()
    if(nuclearCopy113&&nuclearText)setTitle113(nuclearCopy113,`核彈說明資訊：${nuclearText}。儘快把部隊拉出致命半徑，防空洞在半徑內也擋不住核爆；按「定位」可把畫面移到落點，按空白鍵跳到警報位置。`)
    const visibilityText=(inviteVisibility113?.textContent??'').trim()
    if(inviteVisibility113&&visibilityText){
      const roomCode=(document.getElementById('room-share-code')?.textContent??'').trim()
      const text=`邀請公開狀態資訊：${visibilityText}${roomCode?`目前房間代碼 ${roomCode}。`:''}公開後首頁公開邀請清單會顯示房號與你的稱呼約 30 分鐘，其他玩家可直接應戰；未公開時只有拿到房號、加入連結或 QR Code 的朋友能加入。`
      setTitle113(inviteVisibility113,text)
      setLabel113(inviteVisibility113,text)
    }
  }
  if(bootLoading113||artLoading113||airRaidCopy113||nuclearCopy113||inviteVisibility113){
    const loadingAlertObserver=new MutationObserver(()=>syncLoadingAlertInfo113())
    for(const el of [bootLoading113,artLoading113,airRaidCopy113,nuclearCopy113,inviteVisibility113]){
      if(el)loadingAlertObserver.observe(el,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['hidden','class','value']})
    }
    syncLoadingAlertInfo113()
    if(pauseHelp&&!pauseHelp.textContent?.includes('載入畫面與警報說明文字資訊')){
      pauseHelp.textContent+='載入畫面與警報說明文字資訊：開機載入與戰場集結畫面的標題、進度條、進度文字與狀態小字停留時會同步目前顯示狀態、進度百分比與全文，「重新集結」會寫明目前能不能按；空襲與核彈橫幅右邊的說明文字停留時會同步全文與應對方式（疏散進防空洞、拉出致命半徑）；房間分享區的邀請公開狀態文字會同步目前房號與公開後果。'
    }
  }
}

// 第 114 輪：清單說明小字與面板標籤資訊正確化（只改 main.ts，不新增按鈕）。
// 原本公開邀請清單與風雲錄規則兩段說明小字、「目前選取」與「戰況」
// 兩個面板標籤、洽談面板下方小字只有畫面文字、沒有停留說明：看不出
// 清單目前幾場、規則對自己目前稱呼與勾選的影響，標籤看不出目前選了
// 什麼、戰況到哪個時代。本輪補齊：小字同步全文與目前狀態，標籤同步
// 目前選取與時代／時間／戰況摘要。全部本機顯示文字，不改清單、戰績、
// 選取、洽談、平衡與同步格式；上游版沒有這些控制時自動略過。
{
  const inviteNote114=document.querySelector('.public-invites > small')
  const recordNote114=document.querySelector('.public-match-panel > small')
  const selectionLabel114=document.querySelector('.selection-panel .label')
  const infoLabel114=document.querySelector('.info-panel .label')
  const prejoinNote114=document.querySelector('.prejoin-chat-note')
  const setTitle114=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('title')!==text)el.setAttribute('title',text)}
  const setLabel114=(el:Element|null|undefined,text:string)=>{if(el&&el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)}
  const syncListLabelInfo114=()=>{
    const inviteNoteText=(inviteNote114?.textContent??'').trim()
    if(inviteNote114&&inviteNoteText){
      const inviteCount=document.querySelectorAll('#public-invite-list .public-invite-card').length
      const text=`邀請清單小字資訊：${inviteNoteText}目前清單有 ${inviteCount} 場公開中的邀請，快失效的排在前面；按「進房聊聊」先與對方洽談、接受後才真正加入房間。清單自動更新不會離開你目前的房間，也不會取消進行中的洽談。`
      setTitle114(inviteNote114,text)
      setLabel114(inviteNote114,text)
    }
    const recordNoteText=(recordNote114?.textContent??'').trim()
    if(recordNote114&&recordNoteText){
      const nickname=(document.getElementById('player-nickname') as HTMLInputElement|null)?.value.trim()??''
      const shareCity=(document.getElementById('share-city') as HTMLInputElement|null)?.checked??false
      const text=`風雲錄規則資訊：${recordNoteText}目前${nickname?`稱呼「${nickname}」，公開邀請戰局結束後會以這個稱呼保留公開戰績`:'尚未填稱呼，匿名參賽不留公開紀錄、不影響遊玩'}；網路估算城市目前${shareCity?'同意顯示（不讀 GPS）':'不同意顯示'}，加入房間後這項會鎖定、不能中途改。`
      setTitle114(recordNote114,text)
      setLabel114(recordNote114,text)
    }
    if(selectionLabel114){
      const selectionName=(document.getElementById('selection-name')?.textContent??'').trim()
      const selectionDetail=(document.getElementById('selection-detail')?.textContent??'').trim()
      const text=`目前選取資訊：${selectionName?`目前選的是「${selectionName}」`:'目前未選取任何單位'}${selectionDetail?`（${selectionDetail}）`:''}。左鍵點選部隊或建築、拖曳框選多個單位，右鍵對選取單位下令；點空地或按 Esc 取消選取，不會下達移動命令。`
      setTitle114(selectionLabel114,text)
      setLabel114(selectionLabel114,text)
    }
    if(infoLabel114){
      const era=(document.getElementById('era-label')?.textContent??'').trim()
      const time=(document.getElementById('time-label')?.textContent??'').trim()
      const battleInfo=(document.getElementById('battle-info')?.textContent??'').trim()
      const text=`戰況資訊：${era?`目前是${era}`:'戰局尚未開始'}${time?`，對局時間 ${time}`:''}。${battleInfo?`目前戰況：${battleInfo}`:''}下方「即時戰況」可展開最近操作與戰況訊息；摧毀所有敵方聯盟的主城獲勝。`
      setTitle114(infoLabel114,text)
      setLabel114(infoLabel114,text)
    }
    const prejoinNoteText=(prejoinNote114?.textContent??'').trim()
    if(prejoinNote114&&prejoinNoteText){
      const heading=(document.getElementById('prejoin-chat-heading')?.textContent??'').trim()
      const status=(document.getElementById('prejoin-chat-status')?.textContent??'').trim()
      const text=`洽談小字資訊：${prejoinNoteText}${heading?`目前${heading}。`:''}${status?`目前狀態：${status}`:''}洽談期間不會佔用房間席位，按「接受邀請並加入」才真正進房；戰鬥開始後這個面板會自動消失，只留下房間聊天室。`
      setTitle114(prejoinNote114,text)
      setLabel114(prejoinNote114,text)
    }
  }
  if(inviteNote114||recordNote114||selectionLabel114||infoLabel114||prejoinNote114){
    const listLabelObserver=new MutationObserver(()=>syncListLabelInfo114())
    for(const id of ['public-invite-list','selection-name','selection-detail','era-label','time-label','battle-info','prejoin-chat-heading','prejoin-chat-status']){
      const el=document.getElementById(id)
      if(el)listLabelObserver.observe(el,{childList:true,characterData:true,subtree:true})
    }
    for(const id of ['player-nickname','share-city']){
      document.getElementById(id)?.addEventListener('input',()=>window.setTimeout(syncListLabelInfo114,0))
      document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncListLabelInfo114,0))
    }
    syncListLabelInfo114()
    if(pauseHelp&&!pauseHelp.textContent?.includes('清單說明小字與面板標籤資訊')){
      pauseHelp.textContent+='清單說明小字與面板標籤資訊：公開邀請清單下方小字停留時會同步目前幾場公開中的邀請與自動更新／下架規則；風雲錄規則小字會同步目前稱呼與城市同意勾選對公開戰績的影響；下方「目前選取」標籤會同步目前選的是什麼，「戰況」標籤會同步目前時代、對局時間與戰況摘要；洽談面板下方小字會同步目前洽談對象與狀態，寫明不佔席位、接受後才真正加入。'
    }
  }
}

// 第 115 輪：清單卡片、空狀態與訊息列資訊正確化（只改 main.ts，不新增按鈕）。
// 原本公開邀請卡片停留只顯示房號明細、風雲錄卡片停留只顯示時間與地圖，
// 看不出邀請者與人數、戰績的參賽者與勝方；兩個清單的空狀態（載入中／
// 沒有邀請／載入失敗／還沒有戰績）也沒有停留說明；即時戰況日誌每一列
// 只有停留文字、沒有朗讀全文，尚無訊息時也沒寫明；房間與洽談聊天訊息
// 列沒有停留／朗讀全文，私訊與送達狀態看不出來。本輪補齊：卡片與空
// 狀態同步全文與目前狀態，日誌列與聊天列同步全文。全部本機顯示文字，
// 不改清單、戰績、聊天、平衡與同步格式；上游版沒有這些元素時自動略過。
{
  const inviteList115=document.getElementById('public-invite-list')
  const historyList115=document.getElementById('public-match-list')
  const battleLog115=document.getElementById('battle-message-log')
  const chatLog115=document.getElementById('chat-log')
  const prejoinLog115=document.getElementById('prejoin-chat-log')
  const setInfo115=(el:Element|null|undefined,text:string)=>{
    if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}
  }
  const syncCardInfo115=()=>{
    inviteList115?.querySelectorAll('.public-invite-card').forEach(card=>{
      const title=(card.querySelector('strong')?.textContent??'').trim()
      const detail=(card.querySelector('small')?.textContent??'').trim()
      if(title||detail)setInfo115(card,`公開邀請卡片資訊：${title}。${detail}按卡片上的「進房聊聊」先與對方洽談、接受後才真正加入房間，不會直接開戰；邀請快失效的排在前面，房間開戰、房主離開或約 30 分鐘後會自動下架。`)
    })
    historyList115?.querySelectorAll('.public-match-card').forEach(card=>{
      const parts=Array.from(card.children).map(child=>(child.textContent??'').trim()).filter(Boolean)
      if(parts.length)setInfo115(card,`風雲錄卡片資訊：${parts.join('。')}。這裡只顯示最近十場公開邀請戰績；所在地是網路估算城市（不讀 GPS），未公開表示該玩家沒有同意顯示。點卡片不會加入任何房間。`)
    })
    const syncEmpty115=(list:HTMLElement|null,kind:string)=>{
      list?.querySelectorAll('.public-invite-empty').forEach(empty=>{
        const text=(empty.textContent??'').trim()
        if(!text)return
        const state=/正在/.test(text)?'目前正在載入中，請稍候，不用重複按重新整理。'
          :/無法載入/.test(text)?'目前暫時載入失敗，稍後會自動再試，也可以按「重新整理」立刻再試；這不會斷開你目前的房間。'
          :kind==='invite'?'目前真的沒有公開中的邀請；你可以自己建立真人房間再按「公開邀請」，或輸入朋友的房號加入。清單每 8 秒自動更新。'
          :'目前還沒有公開邀請戰績；公開邀請戰局結束後，有可辨識稱呼的參賽者才會留下紀錄。清單每 30 秒自動更新。'
        setInfo115(empty,`${kind==='invite'?'邀請空狀態資訊':'風雲錄空狀態資訊'}：${text}${state}`)
      })
    }
    syncEmpty115(inviteList115,'invite')
    syncEmpty115(historyList115,'history')
    battleLog115?.querySelectorAll(':scope > div').forEach(item=>{
      const text=(item.textContent??'').trim()
      if(!text)return
      setInfo115(item,/^尚無戰況訊息/.test(text)
        ?`戰況日誌資訊：${text}日誌最多保留最近 30 則，相同訊息 30 秒內重複出現會合併並標示次數。`
        :`戰況日誌資訊：${text}。括號裡是這則訊息發生的對局時間；日誌最多保留最近 30 則，相同訊息 30 秒內重複出現會合併並標示次數。`)
    })
    const syncChatRows115=(log:HTMLElement|null,kind:string)=>{
      log?.querySelectorAll('.chat-message').forEach(row=>{
        const name=(row.querySelector('strong')?.textContent??'').trim()
        const body=(row.querySelector('.chat-body')?.textContent??'').trim()
        const tag=(row.querySelector('.chat-private-tag')?.textContent??'').trim()
        const delivery=(row.querySelector('.chat-delivery')?.textContent??'').trim()
        if(!name&&!body)return
        setInfo115(row,`${kind}資訊：${name}：${body}${tag?`（${tag}）`:''}${delivery?`。送達狀態：${delivery}`:''}。${body==='訊息已靜音'?'這位玩家已被你靜音，訊息內容不會顯示；按訊息旁的「解除靜音」可恢復。':'聊天只保留最近 60 則；靜音只影響你自己看到的畫面，不會通知對方。'}`)
      })
    }
    syncChatRows115(chatLog115,'房間聊天訊息')
    syncChatRows115(prejoinLog115,'洽談訊息')
  }
  const lists115=[inviteList115,historyList115,battleLog115,chatLog115,prejoinLog115].filter(Boolean) as HTMLElement[]
  if(lists115.length){
    const cardObserver115=new MutationObserver(()=>syncCardInfo115())
    for(const list of lists115)cardObserver115.observe(list,{childList:true,characterData:true,subtree:true})
    syncCardInfo115()
    if(pauseHelp&&!pauseHelp.textContent?.includes('清單卡片與訊息列資訊')){
      pauseHelp.textContent+='清單卡片與訊息列資訊：公開邀請卡片停留時會同步邀請者、人數與房號明細，寫明按「進房聊聊」先洽談、接受後才加入；風雲錄卡片會同步時間、地圖、參賽者與勝方，寫明只顯示最近十場、所在地是網路估算城市；兩個清單的空狀態會寫明是載入中、真的沒有還是載入失敗；即時戰況日誌每一列會同步全文與保留規則；房間與洽談聊天每一則會同步全文、私訊與送達狀態。'
    }
  }
}


// 第 116 輪：下拉選單與選項資訊正確化（只改 main.ts，不新增按鈕）。
// 原本戰場地圖、單人戰局、AI 難度、多人隊伍只有標籤有停留說明，
// 下拉選單本身與每個選項沒有說明，看不出海峽／大陸／群島差在哪、
// 難度與隊伍模式各代表什麼；真人房間席位、停戰秒數、相機移動
// 按鍵、聊天收件對象與檢舉原因的每個選項也沒有說明，私訊選項
// 看不出只有對方看得到。本輪補齊：每個選項同步用途與目前是否
// 選取，四個開局選單本身同步目前選擇與適用範圍；動態增減的
// 選項（聊天收件對象、隊伍模式）也會自動補上。全部本機顯示
// 文字，不改選項值、開局、房間、聊天、檢舉、平衡與同步格式；
// 上游版沒有這些選單時自動略過。
{
  type SelectInfo116={name:string;scope?:string;options:Record<string,string>;fallback?:(value:string,text:string)=>string}
  const selectInfo116:Record<string,SelectInfo116>={
    'map-choice':{name:'戰場地圖',scope:'地圖用在單人對抗 AI 與你建立的真人房間；加入別人房間時由房主決定。選擇會存在這部裝置，下次開局沿用；開戰後不能中途換地圖。',options:{
      strait:'兩岸隔著海峽，陸軍與海軍都要用得上。',
      lowland:'陸地為主，部隊主要靠陸路推進。',
      isles:'多座島嶼分散海上，跨島要靠運輸船，每座島最好有主城或前哨存放資源。'}},
    'match-size':{name:'單人戰局',scope:'這個選項只影響單人對抗 AI 的參戰方數，不影響真人房間的席位；選擇會存在這部裝置，下次開局沿用。',options:{
      '2':'你和 1 個 AI 一對一。',
      '4':'你和 3 個 AI 四方混戰，AI 之間也會互相攻擊。'}},
    'ai-difficulty':{name:'AI 難度',scope:'難度用在單人對抗 AI 與先玩 AI 等人應戰的戰局；真人房間空席補上的 AI 固定用標準難度，不受這裡影響。選擇會存在這部裝置，下次開局沿用。',options:{
      easy:'AI 發展較慢，適合第一次玩或練習新戰術。',
      standard:'AI 正常發展與進攻，適合一般對局。',
      hard:'AI 發展與進攻更積極，適合想挑戰的玩家。'}},
    'team-mode':{name:'多人隊伍',scope:'隊伍模式用在你建立的真人房間，聯盟模式會自動調整房間席位；加入別人房間時由房主決定。選擇會存在這部裝置，下次開局沿用。',options:{
      ffa:'每位玩家各自為政，最後存活的一方獲勝；席數可自選 2／4／6／8 席。',
      '2v2':'兩人一隊共 4 席，隊友主城全倒才算輸；席數自動鎖定 4 席。',
      '3v3':'三人一隊共 6 席，隊友主城全倒才算輸；席數自動鎖定 6 席。',
      '4v4':'四人一隊共 8 席，隊友主城全倒才算輸；席數自動鎖定 8 席。'}},
    'room-size':{name:'真人房間席位',options:{},fallback:value=>`建立真人房間時共 ${value} 個席位，開戰時沒有真人加入的空席由 AI 接手；多人隊伍改成聯盟時席數會自動鎖定。`},
    'ceasefire-duration':{name:'停戰秒數',options:{},fallback:(_value,text)=>`提議停戰 ${text}；送出後仍須所有真人席位同意才生效，期間不能造成傷害或摧毀建築，但可以移動、採集、生產與聊天。`},
    'camera-key-preset':{name:'相機移動按鍵',options:{
      qwsd:'W 上、S 下、Q 左、D 右（預設），方向鍵也可以移動鏡頭。',
      ijkl:'I 上、K 下、J 左、L 右，方向鍵也可以移動鏡頭。'}},
    'chat-recipient':{name:'聊天收件對象',options:{all:'訊息送給房間裡所有真人玩家，大家都看得到。'},fallback:(_value,text)=>`只送給「${text.replace(/^私訊：/,'')}」，其他玩家看不到這則訊息。`},
    'prejoin-chat-report-category':{name:'檢舉原因',options:{
      harassment:'對方有騷擾、威脅或辱罵言行時選這個。',
      spam:'對方大量傳送廣告或重複訊息時選這個。',
      other:'其他不當內容選這個；檢舉紀錄不含聊天內容或原始 IP。'}},
  }
  const syncSelectInfo116=(select:HTMLSelectElement,info:SelectInfo116)=>{
    for(const option of Array.from(select.options)){
      const text=(option.textContent??'').trim()
      const description=info.options[option.value]??info.fallback?.(option.value,text)??''
      if(!description)continue
      const title=`下拉選項資訊：${info.name}「${text}」${option.selected?'（目前選取）':''}。${description}`
      if(option.title!==title)option.title=title
    }
    if(info.scope){
      const current=(select.selectedOptions[0]?.textContent??'').trim()
      const title=`下拉選單資訊：${info.name}目前選「${current}」，共 ${select.options.length} 個選項。${info.scope}`
      if(select.title!==title){select.title=title;select.setAttribute('aria-label',title)}
    }
  }
  const selects116=Object.entries(selectInfo116)
    .map(([id,info])=>({select:document.getElementById(id) as HTMLSelectElement|null,info}))
    .filter((entry):entry is {select:HTMLSelectElement;info:SelectInfo116}=>entry.select!==null)
  if(selects116.length){
    for(const {select,info} of selects116){
      syncSelectInfo116(select,info)
      select.addEventListener('change',()=>window.setTimeout(()=>syncSelectInfo116(select,info),0))
      const observer116=new MutationObserver(()=>syncSelectInfo116(select,info))
      observer116.observe(select,{childList:true})
    }
    if(pauseHelp&&!pauseHelp.textContent?.includes('下拉選單與選項資訊')){
      pauseHelp.textContent+='下拉選單與選項資訊：戰場地圖、單人戰局、AI 難度與多人隊伍的下拉選單停留時會寫目前選擇與適用範圍，每個選項會寫用途（海峽／大陸／群島的差別、聯盟模式鎖定席數等）；真人房間席位、停戰秒數、相機移動按鍵、聊天收件對象與檢舉原因的每個選項也都有說明，私訊選項會寫明只有對方看得到。'
    }
  }
}


// 第 117 輪：數值讀值與標誌文字資訊正確化（只改 main.ts，不新增按鈕）。
// 原本主畫面與戰場選單的音樂／音效音量讀值、鏡頭速度與介面大小
// 讀值、重播時間讀值只有數字本身、沒有停留說明，看不出讀值是
// 目前設定還是實際聽到的音量（開關關閉或靜音時調高也聽不到）、
// 重播時間前後兩個數字各是什麼；上方標誌與主畫面標語也沒有
// 說明，看不出點了會不會回主畫面。本輪補齊：各讀值同步目前
// 數字與判讀方式，標誌與標語寫明只是標示、點了不會離開戰局。
// 全部本機顯示文字，不改聲音、鏡頭、介面大小、重播、平衡與
// 同步格式；上游版沒有這些元素時自動略過。
{
  const setInfo117=(el:Element|null,text:string)=>{if(el&&el.getAttribute('title')!==text){el.setAttribute('title',text);el.setAttribute('aria-label',text)}}
  const volumeOutputs117:[string,string,string][]=[
    ['intro-music-volume-value','主畫面背景音樂音量讀值','intro-music-enabled'],
    ['intro-sfx-volume-value','主畫面戰鬥音效音量讀值','intro-sfx-enabled'],
    ['music-volume-value','戰場選單背景音樂音量讀值','intro-music-enabled'],
    ['sfx-volume-value','戰場選單戰鬥音效音量讀值','intro-sfx-enabled'],
  ]
  const syncValueInfo117=()=>{
    for(const [id,name,toggleId] of volumeOutputs117){
      const output=document.getElementById(id)
      if(!output)continue
      const value=(output.textContent??'').trim()
      const toggle=document.getElementById(toggleId) as HTMLInputElement|null
      const off=toggle!==null&&!toggle.checked
      setInfo117(output,`音量讀值資訊：${name}目前是「${value||'尚未顯示'}」，這是滑桿設定的音量大小，0 是無聲、100 是最大。${off?'但對應的聲音開關目前關閉，調高讀值也聽不到，要先回主畫面把開關打開；':'聲音開關開啟時，實際音量依這個讀值播放；'}只影響這部裝置，不會改變房間其他玩家的聲音，設定會存在這部裝置下次沿用。`)
    }
    const cameraOutput=document.querySelector('label[for="camera-speed"] output')
    if(cameraOutput){
      const value=(cameraOutput.textContent??'').trim()
      setInfo117(cameraOutput,`鏡頭速度讀值資訊：目前鍵盤與畫面邊緣平移速度是「${value||'尚未顯示'}」，數字越大鏡頭移動越快（範圍 200–1200 單位／秒）；用右邊滑桿調整，只影響這部裝置的鏡頭移動，不改變部隊速度，設定會存在這部裝置下次沿用。`)
    }
    const hudOutput=document.querySelector('label[for="hud-scale"] output')
    if(hudOutput){
      const value=(hudOutput.textContent??'').trim()
      setInfo117(hudOutput,`介面大小讀值資訊：目前戰場介面大小是「${value||'尚未顯示'}」（範圍 85%–125%），數字越大上方與下方操作列文字越大；螢幕很小時調太大可能擠壓戰場畫面，文字看不清時再調高。用右邊滑桿調整，只影響這部裝置，設定會存在這部裝置下次沿用。`)
    }
    const replayTime117=document.querySelector('#command-grid #replay-time')
    if(replayTime117){
      const value=(replayTime117.textContent??'').trim()
      setInfo117(replayTime117,`重播時間讀值資訊：目前重播時間是「${value||'尚未顯示'}」，斜線前是現在播到的時間、斜線後是整場重播總長；播完後會多顯示狀態驗證通過或失敗。用下方進度條或 J／L 前後跳轉，重播只是播放錄影，不能下命令，也不會改變原戰局結果。`)
    }
    const mark117=document.querySelector('#top-hud .mark')
    if(mark117)setInfo117(mark117,'標誌資訊：這是《南海爭霸》的標誌與「即時戰略」標示，只是顯示遊戲名稱，點了不會回主畫面、不會離開戰局，也不會下命令；要離開戰局請按右邊「選單」再選結束戰局。')
    const overline117=document.querySelector('#intro .overline')
    if(overline117)setInfo117(overline117,'標語資訊：「築城拓土・逐鹿南海」是主畫面標語，意思是拓荒築城、爭奪南海領土；只是裝飾文字，點了不會開始遊戲。單人按「單人對抗 AI」，真人對戰在下方建立或加入房間。')
    const tagline117=document.querySelector('#intro .intro-panel>p')
    if(tagline117){
      const value=(tagline117.textContent??'').trim()
      setInfo117(tagline117,`玩法簡介資訊：${value}勝利條件是摧毀所有敵方聯盟的主城；這段只是簡介文字，點了不會開始遊戲。`)
    }
  }
  const watched117:Element[]=[]
  for(const [id] of volumeOutputs117){const el=document.getElementById(id);if(el)watched117.push(el)}
  for(const selector of ['label[for="camera-speed"] output','label[for="hud-scale"] output','#command-grid','#top-hud .mark','#intro .overline','#intro .intro-panel>p']){
    const el=document.querySelector(selector);if(el)watched117.push(el)
  }
  if(watched117.length){
    const observer117=new MutationObserver(()=>syncValueInfo117())
    for(const el of watched117)observer117.observe(el,{childList:true,characterData:true,subtree:true})
    for(const id of ['intro-music-enabled','intro-sfx-enabled'])document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncValueInfo117,0))
    syncValueInfo117()
    if(pauseHelp&&!pauseHelp.textContent?.includes('數值讀值與標誌文字資訊')){
      pauseHelp.textContent+='數值讀值與標誌文字資訊：主畫面與戰場選單的音樂／音效音量讀值停留時會寫目前數字、0 無聲到 100 最大，以及聲音開關關閉時調高也聽不到；鏡頭速度與介面大小讀值會寫目前數字與範圍；重播時間讀值會寫斜線前後各是什麼；上方標誌與主畫面標語停留時會寫只是標示、點了不會離開戰局或開始遊戲。'
    }
  }
}


// 第 118 輪：畫面區塊與對話框標籤資訊正確化（只改 main.ts，
// 不新增按鈕）。原本上方／下方操作列、選取／指令／戰況三個
// 面板、主畫面與真人對戰／公開邀請／風雲錄區塊、房間聊天室
// 容器都沒有區塊標籤，朗讀時分不清目前在哪一區、區塊是顯示
// 還是隱藏；結算與戰場選單兩個外層也沒有對話框標籤，標題與
// 說明沒有連起來。本輪補齊：各區塊同步目前顯示狀態與內容
// 順序，結算／選單補對話框角色與標題／說明連結。區塊只同步
// aria-label、不設 title，避免滑鼠停在區塊空白處跳出說明擋住
// 操作。全部本機顯示文字，不改版面、操作、平衡與同步格式；
// 上游版沒有這些區塊時自動略過。
{
  const setRegion118=(el:Element|null,text:string)=>{
    if(!el)return
    if(!el.getAttribute('role'))el.setAttribute('role','region')
    if(el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)
  }
  const visible118=(el:Element|null)=>Boolean(el&&!el.classList.contains('hidden'))
  const state118=(el:Element|null)=>visible118(el)?'目前顯示中':'目前隱藏'
  const text118=(selector:string)=>(document.querySelector(selector)?.textContent??'').trim()
  const count118=(selector:string)=>document.querySelector(selector)?.children.length??0
  const syncRegionInfo118=()=>{
    const topHud118=document.getElementById('top-hud')
    setRegion118(topHud118,`上方操作列區塊資訊：${state118(topHud118)}，由左到右是遊戲標誌、資源欄、人口與上方操作按鈕（閒置拓荒者、速度、戰況、公開邀請、聲音、地圖、全螢幕、選單）。資源與人口數字停留時有各自說明，這一列不會下達部隊命令。`)
    const bottomHud118=document.getElementById('bottom-hud')
    setRegion118(bottomHud118,`下方操作列區塊資訊：${state118(bottomHud118)}，由左到右是目前選取、指令分頁與戰況三個面板，上緣可上下拖曳拉高或拉低、雙擊還原預設。螢幕很小時文字維持可讀大小，面板內容可捲動，不會被工作列擋住。`)
    const selection118=text118('#selection-name')
    setRegion118(document.querySelector('.selection-panel'),`目前選取面板區塊資訊：${selection118?`現在選取「${selection118}」`:'現在尚未選取'}，這一格有選取特寫、名稱、明細、耐久條與行為按鈕（攻擊／防禦／巡邏／拆除）。左鍵點單位或建築選取，拖曳框選多個，點空地或 Esc 取消選取不會下達移動命令。`)
    const activeTab118=text118('.command-tabs .tab.active')
    setRegion118(document.querySelector('.command-panel'),`指令面板區塊資訊：目前分頁是「${activeTab118||'尚未顯示'}」，上方先寫目前選取可用的操作，再依建造／訓練／時代／研究／市場分頁顯示指令卡片。時代／研究／市場是全隊指令永遠顯示，建造要先選拓荒者、訓練要先選生產建築。`)
    const era118=text118('#era-label')
    setRegion118(document.querySelector('.info-panel'),`戰況面板區塊資訊：${era118?`目前是${era118}`:'時代尚未顯示'}，這一格有時代、對局時間、目標與主城存活、目前看得到的敵軍，以及「即時戰況」日誌。敵方數字只算目前看得到的，不會洩漏迷霧裡的情報。`)
    const intro118=document.getElementById('intro')
    setRegion118(document.querySelector('.intro-panel'),`主畫面區塊資訊：${state118(intro118)}，由上到下是標題與主視覺、選擇勢力、開局選項、聲音設定、單人／教學／線上對戰入口，再往下是真人房間、公開邀請與南海風雲錄。點《南海爭霸》進自己的遊戲，公開邀請與另一邊共用同一套房間。`)
    const lobby118=text118('#lobby-stage')
    setRegion118(document.querySelector('.network-panel'),`真人對戰區塊資訊：${lobby118?`目前階段是「${lobby118}」`:'目前尚未建立或加入房間'}，這一區建立或加入真人房間、分享房號與準備開戰。房間只有一套，不分我的房間／他的房間，任一邊開啟的公開邀請兩邊都看得到、能互相加入同一戰場。`)
    const inviteCount118=count118('#public-invite-list')
    setRegion118(document.getElementById('public-invites'),`公開邀請區塊資訊：清單目前有 ${inviteCount118} 筆，每 8 秒自動更新，快失效的排前面。按「進房聊聊」先洽談、接受後才真正加入，不會直接開戰；重新整理不會離開目前房間、不會取消進行中的洽談。`)
    const recordCount118=count118('#public-match-list')
    setRegion118(document.querySelector('.public-match-panel'),`南海風雲錄區塊資訊：目前顯示 ${recordCount118} 筆最近公開戰績，所在地是網路估算城市、不讀 GPS，未公開表示沒有同意顯示。點戰績卡片不會加入任何房間，也不會改變目前設定。`)
    const chatPanel118=document.getElementById('chat-panel')
    const chatCount118=count118('#chat-log')
    setRegion118(chatPanel118,`房間聊天室區塊資訊：${state118(chatPanel118)}，目前保留 ${chatCount118} 則訊息，可選所有真人玩家或私訊一位玩家，私訊只有對方看得到。戰鬥開始後洽談面板自動消失，只留下這個房間聊天室，不會擋住戰場。`)
    const roomShare118=document.getElementById('room-share')
    const roomCode118=text118('#room-share-code')
    setRegion118(roomShare118,`房間分享區塊資訊：${state118(roomShare118)}${roomCode118?`，目前房間代碼是「${roomCode118}」`:''}，可複製房間代碼、加入連結或用 QR Code 分享。朋友開啟連結或掃描後會自動填入房號，確認後按「加入房間」才連線；保持頁面開啟，房主離開房間就結束。`)
    const joinPanel118=document.getElementById('join-room-panel')
    setRegion118(joinPanel118,`加入房間區塊資訊：${state118(joinPanel118)}，輸入朋友分享的 6 碼房號或貼上加入連結後按「加入房間」連線，返回或 Esc 取消不會離開目前畫面設定。加入別人創造的房間不需要先建立自己的房間。`)
    const result118=document.getElementById('result')
    if(result118){
      result118.setAttribute('role','dialog')
      result118.setAttribute('aria-modal','true')
      result118.setAttribute('aria-labelledby','result-title')
      result118.setAttribute('aria-describedby','result-copy')
      const title118=text118('#result-title')
      const label118=`結算對話框資訊：${state118(result118)}${title118?`，結果是「${title118}」`:''}，看完結算數據後可再戰一局或返回主畫面，戰場本身不能再下令。`
      if(result118.getAttribute('aria-label')!==label118)result118.setAttribute('aria-label',label118)
    }
    const pause118=document.getElementById('pause')
    if(pause118){
      const heading118=pause118.querySelector('.pause-card>h2')
      if(heading118&&!heading118.id)heading118.id='pause-title'
      const help118=pause118.querySelector('.pause-card>p')
      if(help118&&!help118.id)help118.id='pause-help-text'
      pause118.setAttribute('role','dialog')
      pause118.setAttribute('aria-modal','true')
      if(heading118)pause118.setAttribute('aria-labelledby',heading118.id)
      if(help118)pause118.setAttribute('aria-describedby',help118.id)
      const label118=`戰場選單對話框資訊：${state118(pause118)}，裡面有操作說明、聲音與鏡頭／介面大小設定、存檔與重播，以及返回戰場、投降、離開與重連。按 Esc 或「返回戰場」只關選單，不會離開戰局。`
      if(pause118.getAttribute('aria-label')!==label118)pause118.setAttribute('aria-label',label118)
    }
  }
  const watched118:Element[]=[]
  for(const selector of ['#top-hud','#bottom-hud','.selection-panel','.command-panel','.info-panel','#intro','.intro-panel','.network-panel','#public-invites','#public-invite-list','.public-match-panel','#public-match-list','#chat-panel','#chat-log','#room-share','#join-room-panel','#result','#pause','#selection-name','#era-label','#lobby-stage','#room-share-code','#result-title']){
    const el=document.querySelector(selector);if(el)watched118.push(el)
  }
  if(watched118.length){
    const observer118=new MutationObserver(()=>syncRegionInfo118())
    for(const el of watched118)observer118.observe(el,{attributes:true,attributeFilter:['class'],childList:true,characterData:true,subtree:true})
    syncRegionInfo118()
    if(pauseHelp&&!pauseHelp.textContent?.includes('畫面區塊與對話框標籤資訊')){
      pauseHelp.textContent+='畫面區塊與對話框標籤資訊：上方／下方操作列、選取／指令／戰況面板、主畫面與真人對戰／公開邀請／風雲錄區塊、房間聊天室都有區塊朗讀標籤，會寫目前顯示還是隱藏、內容順序與目前選取／分頁／時代／清單筆數；結算與戰場選單是對話框，標題與說明已連起來朗讀。區塊標籤只給朗讀，滑鼠停在區塊空白處不會跳出說明擋操作。'
    }
  }
}


// 第 119 輪：按鈕群組與設定區塊標籤資訊正確化（只改 main.ts，
// 不新增按鈕）。原本勢力選擇、行為按鈕、指令分頁、上方操作
// 按鈕、開局入口、建立／加入房間選擇、加入確認、存檔／重播
// 動作、主畫面與戰場選單聲音設定、鏡頭設定與重播控制這些
// 群組都沒有群組標籤，朗讀時只聽到一顆顆按鈕，分不清這一組
// 是做什麼的、目前選了哪個、整組顯示還是隱藏。本輪補齊：
// 各群組同步目前選擇／顯示狀態與用途，群組只同步 aria-label、
// 不設 title，避免滑鼠停在群組空白處跳出說明擋操作。全部本機
// 顯示文字，不改版面、操作、平衡與同步格式；上游版沒有這些
// 群組時自動略過。
{
  const setGroup119=(el:Element|null,text:string)=>{
    if(!el)return
    if(!el.getAttribute('role'))el.setAttribute('role','group')
    if(el.getAttribute('aria-label')!==text)el.setAttribute('aria-label',text)
  }
  const visible119=(el:Element|null)=>Boolean(el&&!el.classList.contains('hidden'))
  const state119=(el:Element|null)=>visible119(el)?'目前顯示中':'目前隱藏'
  const text119=(selector:string)=>(document.querySelector(selector)?.textContent??'').trim()
  const value119=(id:string)=>(document.getElementById(id) as HTMLInputElement|null)?.value??''
  const checked119=(id:string)=>Boolean((document.getElementById(id) as HTMLInputElement|null)?.checked)
  const syncGroupInfo119=()=>{
    const faction119=document.querySelector('#faction-options .faction-choice.active strong')?.textContent?.trim()??''
    const factionCount119=document.querySelectorAll('#faction-options .faction-choice').length
    setGroup119(document.getElementById('faction-options'),`勢力選擇群組資訊：共有 ${factionCount119} 個勢力可選${faction119?`，目前選「${faction119}」`:''}，點任一勢力卡片切換，選擇會存在這部裝置，下次開局沿用。勢力加成只影響你這一隊，加入別人房間時也用你選的勢力。`)
    const behavior119=document.getElementById('behavior-controls')
    const activeBehavior119=Array.from(document.querySelectorAll('#behavior-controls [data-behavior].active')).map(el=>el.textContent?.trim()).filter(Boolean).join('、')
    setGroup119(behavior119,`行為按鈕群組資訊：${state119(behavior119)}${activeBehavior119?`，目前選取部隊的行為是「${activeBehavior119}」`:''}，由左到右是攻擊、防禦、巡邏與拆除。選取作戰部隊時才顯示，混合狀態時按下會把全部改成同一行為；沒有選取部隊時整組隱藏，不會擋住戰場。`)
    const activeTab119=text119('.command-tabs .tab.active')
    setGroup119(document.querySelector('.command-tabs'),`指令分頁群組資訊：目前分頁是「${activeTab119||'尚未顯示'}」，共有建造、訓練、時代、研究、市場五個分頁，點分頁切換下方指令卡片。時代／研究／市場是全隊指令永遠可用，建造要先選拓荒者、訓練要先選生產建築。`)
    const topActions119=document.querySelector('.top-actions')
    const population119=text119('#population')
    setGroup119(topActions119,`上方操作按鈕群組資訊：${population119?`目前${population119}，`:''}由左到右是連線品質、人口、閒置拓荒者、速度、戰況、公開邀請、聲音、地圖、全螢幕與選單。這些按鈕只操作畫面與設定，不會下達部隊命令；按鈕之間留有間距，不會連在一起。`)
    setGroup119(document.querySelector('.intro-actions'),'開局入口群組資訊：由左到右是單人對抗 AI、實戰教學與線上對戰。單人與教學立刻開局，線上對戰開啟共用房間，公開邀請與另一邊共用同一套、兩邊都看得到；三個入口只選一種玩法，不會同時開兩局。')
    setGroup119(document.querySelector('.network-choice'),'建立或加入房間選擇群組資訊：左邊建立真人房間（你當房主，分享房號給朋友），右邊加入真人房間（輸入朋友的 6 碼房號）。房間只有一套，不分我的房間／他的房間；也可以直接從下方公開邀請進房聊聊加入。')
    const joinPanel119=document.getElementById('join-room-panel')
    setGroup119(document.querySelector('.join-actions'),`加入確認群組資訊：加入房間面板${visible119(joinPanel119)?'目前顯示中':'目前隱藏'}，左邊「加入房間」用上方輸入的房號連線，右邊「返回」取消並收起面板，不會離開目前畫面設定。房號填錯會白話說明原因，不會直接開戰。`)
    const checkpoint119=document.querySelector('.checkpoint-actions')
    setGroup119(checkpoint119,`存檔與重播動作群組資訊：${state119(checkpoint119)}，由左到右是儲存戰局、載入戰局、匯出重播與載入重播。多人戰局進行中整組隱藏，不能中途存檔或載入；載入前會先確認，未儲存進度可能遺失。`)
    const musicOn119=checked119('intro-music-enabled'),sfxOn119=checked119('intro-sfx-enabled')
    setGroup119(document.querySelector('.intro-audio-settings'),`主畫面聲音設定群組資訊：背景音樂目前${musicOn119?`開啟（音量 ${value119('intro-music-volume')}%）`:'關閉'}、戰鬥音效目前${sfxOn119?`開啟（音量 ${value119('intro-sfx-volume')}%）`:'關閉'}。開關與音量只影響這部裝置，不會更改房間其他玩家的聲音，設定會存在這部裝置下次沿用。`)
    setGroup119(document.querySelector('#pause .audio-settings'),`戰場選單聲音設定群組資訊：背景音樂音量目前 ${value119('music-volume')}%、戰鬥音效音量目前 ${value119('sfx-volume')}%，和主畫面是同一組設定，改這裡主畫面也會跟著變。聲音開關關閉時調高滑桿也聽不到，要回主畫面打開開關；只影響這部裝置。`)
    setGroup119(document.querySelector('.camera-speed-settings'),`鏡頭與介面設定群組資訊：鏡頭平移速度目前 ${value119('camera-speed')} 單位／秒、戰場介面大小目前 ${value119('hud-scale')}%。速度只影響鍵盤與畫面邊緣平移，不影響部隊速度；介面調太大會擠壓戰場，螢幕小或下方有工作列時不要調到擋住操作列。設定只影響這部裝置並會記住。`)
    const replay119=document.querySelector('#command-grid .replay-controls')
    if(replay119){
      const replayTime119=text119('#command-grid #replay-time')
      setGroup119(replay119,`重播控制群組資訊：目前顯示中${replayTime119?`，重播時間 ${replayTime119}`:''}，由左到右是暫停／繼續、播放速度、進度條與時間讀值。重播只是播放錄影，不能下命令，也不會改變原戰局結果；空白鍵或 K 暫停，J／L 前後跳。`)
    }
    const roomCode119=text119('#room-share-code')
    setGroup119(document.querySelector('.room-link-preview'),`加入連結預覽群組資訊：${roomCode119?`目前是房間 ${roomCode119} 的加入連結、連結欄位與 QR Code`:'尚未建立房間，連結與 QR Code 還不能用'}。把連結或 QR Code 給朋友，朋友開啟或掃描只會自動填入房號，確認後按「加入房間」才連線；自己點連結不會加入房間。`)
  }
  const watched119:Element[]=[]
  for(const selector of ['#faction-options','#behavior-controls','.command-tabs','.top-actions','.intro-actions','.network-choice','.join-actions','#join-room-panel','.checkpoint-actions','.intro-audio-settings','#pause .audio-settings','.camera-speed-settings','#command-grid','.room-link-preview','#room-share-code','#population']){
    const el=document.querySelector(selector);if(el)watched119.push(el)
  }
  if(watched119.length){
    const observer119=new MutationObserver(()=>syncGroupInfo119())
    for(const el of watched119)observer119.observe(el,{attributes:true,attributeFilter:['class'],childList:true,characterData:true,subtree:true})
    for(const id of ['intro-music-enabled','intro-sfx-enabled','intro-music-volume','intro-sfx-volume','music-volume','sfx-volume','camera-speed','hud-scale']){
      document.getElementById(id)?.addEventListener('input',()=>window.setTimeout(syncGroupInfo119,0))
      document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncGroupInfo119,0))
    }
    syncGroupInfo119()
    if(pauseHelp&&!pauseHelp.textContent?.includes('按鈕群組與設定區塊標籤資訊')){
      pauseHelp.textContent+='按鈕群組與設定區塊標籤資訊：勢力選擇、行為按鈕、指令分頁、上方操作按鈕、開局入口、建立／加入房間選擇、存檔／重播動作、聲音與鏡頭設定、重播控制都有群組朗讀標籤，會寫目前選了哪個、整組顯示還是隱藏與每個位置是什麼。群組標籤只給朗讀，滑鼠停在群組空白處不會跳出說明擋操作，按鈕也不會連在一起。'
    }
  }
}


// 第 120 輪：清單項目位置與總數資訊正確化（只改 main.ts，
// 不新增按鈕）。原本公開邀請、風雲錄、房間席位、勢力卡片、
// 指令卡片、資源欄、行為與分頁、聊天與戰況訊息列只寫內容
// 本身，朗讀或停留時看不出這是清單裡第幾項、總共幾項，
// 清單增減後位置也無從對照。本輪補齊：每一項同步
// aria-posinset／aria-setsize，並在停留／朗讀全文後面加上
// 第幾項、共幾項；清單增減時自動重算，不重複疊加。
// 全部本機顯示文字，不改版面、操作、平衡與同步格式；
// 上游版沒有這些清單時自動略過。
{
  const suffix120=/清單位置資訊：這是[\s\S]*$/
  const syncList120=(items:Element[],label:string,note:string)=>{
    const total=items.length
    items.forEach((item,index)=>{
      const suffix=`清單位置資訊：這是${label}第 ${index+1} 項，共 ${total} 項。${note}`
      if(item.getAttribute('aria-posinset')!==String(index+1))item.setAttribute('aria-posinset',String(index+1))
      if(item.getAttribute('aria-setsize')!==String(total))item.setAttribute('aria-setsize',String(total))
      for(const attr of ['title','aria-label']){
        const current=item.getAttribute(attr)??''
        if(attr==='aria-label'&&!current&&item.tagName==='BUTTON')continue
        if(current.endsWith(suffix))continue
        const base=current.replace(suffix120,'').trim()
        const fallback=(item.textContent??'').replace(/\s+/g,' ').trim().slice(0,80)
        const text=`${base||fallback}${base||fallback?'。':''}${suffix}`
        if(item.getAttribute(attr)!==text)item.setAttribute(attr,text)
      }
    })
  }
  const all120=(selector:string)=>Array.from(document.querySelectorAll(selector))
  const syncPositionInfo120=()=>{
    syncList120(all120('#public-invite-list .public-invite-card'),'公開邀請清單','邀請快失效的排在前面，位置越前越快下架。')
    syncList120(all120('#public-match-list .public-match-card'),'南海風雲錄','只顯示最近十場，越前面越新。')
    syncList120(all120('#room-roster .lobby-seat'),'房間席位名冊','席位順序固定，空席開戰時由 AI 接手。')
    syncList120(all120('#faction-options .faction-choice'),'勢力選擇','點任一勢力卡片切換，選擇會存在這部裝置。')
    syncList120(all120('#command-grid > button'),'指令卡片','卡片順序依目前分頁與選取對象決定，換分頁後會重新排列。')
    syncList120(all120('#resource-hud .resource-chip'),'資源欄','順序固定，數字是目前存量。')
    syncList120(all120('#behavior-controls > button'),'行為按鈕','選取作戰部隊時才顯示，混合狀態時按下會把全部改成同一行為。')
    syncList120(all120('.command-tabs .tab'),'指令分頁','時代／研究／市場永遠可用，建造與訓練要先選對對象。')
    syncList120(all120('#chat-log .chat-message'),'房間聊天訊息','越後面越新，只保留最近 60 則。')
    syncList120(all120('#prejoin-chat-log .chat-message'),'洽談訊息','越後面越新，戰鬥開始後洽談面板會自動消失。')
    syncList120(all120('#battle-message-log > div'),'即時戰況日誌','越後面越新，最多保留最近 30 則。')
    syncList120(all120('#christmas-surprise .christmas-gift-list > div'),'聖誕驚喜內容','只是節日祝福，不會給部隊或資源。')
  }
  const watched120:Element[]=[]
  for(const selector of ['#public-invite-list','#public-match-list','#room-roster','#faction-options','#command-grid','#resource-hud','#behavior-controls','.command-tabs','#chat-log','#prejoin-chat-log','#battle-message-log','#christmas-surprise']){
    const el=document.querySelector(selector);if(el)watched120.push(el)
  }
  if(watched120.length){
    const observer120=new MutationObserver(()=>syncPositionInfo120())
    for(const el of watched120)observer120.observe(el,{childList:true,characterData:true,subtree:true})
    syncPositionInfo120()
    if(pauseHelp&&!pauseHelp.textContent?.includes('清單項目位置與總數資訊')){
      pauseHelp.textContent+='清單項目位置與總數資訊：公開邀請、風雲錄、房間席位、勢力與指令卡片、資源欄、行為與分頁、聊天與戰況訊息每一項都會寫第幾項、共幾項，清單增減時自動重算。公開邀請越前越快下架，聊天與戰況越後面越新；位置資訊只寫在停留與朗讀文字裡，不會多出按鈕，也不會擋住戰場。'
    }
  }
}

// 第 121 輪：進度條與滑桿朗讀數值資訊正確化（只改 main.ts，
// 不新增按鈕）。原本指令卡片進度條、選取耐久／訓練／拆除／
// B-2 倒數條只有百分比數字，朗讀時聽不出是誰的進度、還剩
// 多少；載入進度條進行中也沒有朗讀數值；音量／鏡頭／介面
// 滑桿朗讀只唸「8%」之類的裸數字，看不出範圍與意思。本輪
// 補齊：每條進度條同步 aria-valuetext（名稱、百分比、還剩
// 多少與目前狀態），滑桿朗讀數值寫明單位、範圍與意思。
// 全部本機顯示文字，不改版面、操作、平衡與同步格式；
// 上游版沒有這些元素時自動略過。
{
  const setValueText121=(el:Element,text:string)=>{
    if(el.getAttribute('aria-valuetext')!==text)el.setAttribute('aria-valuetext',text)
  }
  const percent121=(el:Element)=>{
    const now=Number(el.getAttribute('aria-valuenow'))
    if(Number.isFinite(now))return Math.max(0,Math.min(100,Math.round(now)))
    const fill=el.querySelector('i') as HTMLElement|null
    const width=Number.parseFloat(fill?.style.width??'')
    return Number.isFinite(width)?Math.max(0,Math.min(100,Math.round(width))):null
  }
  const syncProgressInfo121=()=>{
    for(const bar of Array.from(document.querySelectorAll('#command-grid .card-progress'))){
      const percent=percent121(bar);if(percent===null)continue
      const card=bar.closest('button')
      const name=card?.querySelector('strong')?.textContent?.trim()||'指令'
      const detail=card?.querySelector('small')?.textContent?.trim()??''
      if(!bar.getAttribute('aria-label'))bar.setAttribute('aria-label',`${name}進度`)
      setValueText121(bar,`進度條朗讀數值資訊：${name}進度 ${percent}%，還剩 ${100-percent}%${detail?`，目前狀態「${detail}」`:''}。進度滿了才會完成，取消或缺少設施時進度會停住，原因看卡片小字。`)
    }
    const tracks121:[string,string,string][]=[
      ['.selection-panel .health-track','耐久','耐久歸零單位或建築就會被摧毀，低耐久時盡快撤退治療或維修'],
      ['.selection-panel .train-track:not(.b2-mission-track)','訓練進度','滿了單位會出現在建築旁或前往集合點，佇列裡還有幾名看選取明細'],
      ['.selection-panel .demolish-track','拆除工作進度','滿了建築會被拆除並返還材料，拆除中不能再生產或研究'],
      ['.selection-panel .b2-mission-track','B-2 投彈倒數進度','滿了代表倒數結束，核彈警報橫幅會寫落點與疏散提醒'],
    ]
    for(const [selector,label,note] of tracks121){
      for(const bar of Array.from(document.querySelectorAll(selector))){
        const percent=percent121(bar);if(percent===null)continue
        if(!bar.getAttribute('aria-label'))bar.setAttribute('aria-label',label)
        setValueText121(bar,`進度條朗讀數值資訊：${label} ${percent}%，還剩 ${100-percent}%。${note}。`)
      }
    }
    for(const progress of Array.from(document.querySelectorAll('#art-loading progress,#boot-loading progress'))){
      const el=progress as HTMLProgressElement
      const percent=el.max>0?Math.max(0,Math.min(100,Math.round(el.value/el.max*100))):0
      const output=el.parentElement?.querySelector('output')?.textContent?.trim()??''
      if(!el.getAttribute('aria-label'))el.setAttribute('aria-label','載入進度')
      setValueText121(el,`進度條朗讀數值資訊：載入進度 ${percent}%${output?`，目前狀態「${output}」`:''}。載入完成前畫面還不能操作，失敗時會出現重新集結按鈕，不用重新整理整頁。`)
    }
    const sliders121:[string,(value:string)=>string][]=[
      ['music-volume',value=>`滑桿朗讀數值資訊：背景音樂音量 ${value}%（0 無聲、100 最大）。聲音開關關閉時調高也聽不到，只影響這部裝置。`],
      ['intro-music-volume',value=>`滑桿朗讀數值資訊：背景音樂音量 ${value}%（0 無聲、100 最大）。聲音開關關閉時調高也聽不到，只影響這部裝置。`],
      ['sfx-volume',value=>`滑桿朗讀數值資訊：戰鬥音效音量 ${value}%（0 無聲、100 最大）。聲音開關關閉時調高也聽不到，只影響這部裝置。`],
      ['intro-sfx-volume',value=>`滑桿朗讀數值資訊：戰鬥音效音量 ${value}%（0 無聲、100 最大）。聲音開關關閉時調高也聽不到，只影響這部裝置。`],
      ['camera-speed',value=>`滑桿朗讀數值資訊：鏡頭平移速度 ${value} 單位／秒（範圍 200–1200）。只影響鍵盤與畫面邊緣平移，不影響部隊速度；點兩下還原預設 590。`],
      ['hud-scale',value=>`滑桿朗讀數值資訊：戰場介面大小 ${value}%（範圍 85%–125%）。調太大會擠壓戰場，螢幕小或下方有工作列時不要調到擋住操作列；點兩下還原預設 100%。`],
    ]
    for(const [id,format] of sliders121){
      const slider=document.getElementById(id) as HTMLInputElement|null
      if(slider)setValueText121(slider,format(slider.value))
    }
  }
  const watched121:Element[]=[]
  for(const selector of ['#command-grid','.selection-panel','#art-loading','#boot-loading']){
    const el=document.querySelector(selector);if(el)watched121.push(el)
  }
  if(watched121.length){
    const observer121=new MutationObserver(()=>syncProgressInfo121())
    for(const el of watched121)observer121.observe(el,{attributes:true,attributeFilter:['aria-valuenow','class','value'],childList:true,characterData:true,subtree:true})
    for(const id of ['music-volume','intro-music-volume','sfx-volume','intro-sfx-volume','camera-speed','hud-scale']){
      document.getElementById(id)?.addEventListener('input',()=>window.setTimeout(syncProgressInfo121,0))
      document.getElementById(id)?.addEventListener('change',()=>window.setTimeout(syncProgressInfo121,0))
    }
    syncProgressInfo121()
    if(pauseHelp&&!pauseHelp.textContent?.includes('進度條與滑桿朗讀數值資訊')){
      pauseHelp.textContent+='進度條與滑桿朗讀數值資訊：指令卡片進度條、選取耐久／訓練／拆除／B-2 倒數條與載入進度條朗讀時會唸名稱、百分比、還剩多少與目前狀態；音量、鏡頭速度與介面大小滑桿朗讀時會唸單位、範圍與意思，不再只是裸數字。這些只寫在朗讀數值裡，不會多出按鈕，也不會擋住戰場。'
    }
  }
}

// 第 122 輪：輸入欄位屬性與房號錯誤狀態資訊正確化（只改
// main.ts，不新增按鈕）。原本公開邀請顯示名稱沒有自動填入／
// Enter 提示、聊天與稱呼欄位沒有大小寫與拼字檢查設定，
// 下拉選單、勾選框、滑桿與檔案欄位多半沒有 name，瀏覽器
// 與朗讀軟體分不清欄位用途；房號打錯時也沒有錯誤狀態標記，
// 只靠停留說明。本輪補齊：每個欄位寫明 name 與適合的
// autocomplete／autocapitalize／spellcheck／enterkeyhint／
// inputmode，標籤補上 for 對應，音量讀值補上 for 對應滑桿，
// 房號依驗證結果同步 aria-invalid。全部本機屬性，不改版面、
// 操作、平衡與同步格式；上游版沒有這些欄位時自動略過。
{
  const setAttr122=(el:Element,name:string,value:string)=>{
    if(el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const textFields122:[string,Record<string,string>][]=[
    ['player-nickname',{name:'player-nickname',autocomplete:'nickname',autocapitalize:'words',spellcheck:'false',enterkeyhint:'done',inputmode:'text'}],
    ['invite-nickname',{name:'invite-nickname',autocomplete:'nickname',autocapitalize:'words',spellcheck:'false',enterkeyhint:'done',inputmode:'text'}],
    ['room-code',{name:'room-code',autocomplete:'off',autocapitalize:'characters',spellcheck:'false',enterkeyhint:'go',inputmode:'text'}],
    ['room-share-url-copy',{name:'room-share-url',autocomplete:'off',autocapitalize:'off',spellcheck:'false',enterkeyhint:'done',inputmode:'url','aria-readonly':'true'}],
    ['chat-input',{name:'chat-message',autocomplete:'off',autocapitalize:'sentences',spellcheck:'true',enterkeyhint:'send',inputmode:'text'}],
    ['prejoin-chat-input',{name:'prejoin-chat-message',autocomplete:'off',autocapitalize:'sentences',spellcheck:'true',enterkeyhint:'send',inputmode:'text'}],
  ]
  const choiceFields122=[
    'open-public-invite','nuclear-era-enabled','share-city',
    'intro-music-enabled','intro-sfx-enabled',
    'intro-music-volume','intro-sfx-volume','music-volume','sfx-volume',
    'camera-speed','hud-scale','replay-seek',
    'map-choice','match-size','ai-difficulty','team-mode','room-size',
    'chat-recipient','prejoin-chat-report-category','camera-key-preset',
    'ceasefire-duration','replay-speed',
  ]
  const fileFields122:[string,string][]=[
    ['replay-file','選擇重播檔案（JSON）'],
    ['checkpoint-file','選擇存檔檔案（JSON）'],
  ]
  const syncFieldInfo122=()=>{
    for(const [id,attrs] of textFields122){
      const el=document.getElementById(id);if(!el)continue
      for(const [name,value] of Object.entries(attrs))setAttr122(el,name,value)
      const label=el.closest('label')
      if(label&&!label.htmlFor)label.htmlFor=id
    }
    for(const id of choiceFields122){
      const el=document.getElementById(id);if(!el)continue
      setAttr122(el,'name',id)
      setAttr122(el,'autocomplete','off')
      const label=el.closest('label')
      if(label&&!label.htmlFor)label.htmlFor=id
    }
    for(const [id,labelText] of fileFields122){
      const el=document.getElementById(id);if(!el)continue
      setAttr122(el,'name',id)
      if(!el.getAttribute('aria-label'))el.setAttribute('aria-label',`輸入欄位資訊：${labelText}，選好後會檢查內容，格式不對不會載入。`)
    }
    for(const id of ['intro-music-volume','intro-sfx-volume','music-volume','sfx-volume']){
      const output=document.getElementById(`${id}-value`)
      if(output)setAttr122(output,'for',id)
    }
    const roomCode122=document.getElementById('room-code') as HTMLInputElement|null
    if(roomCode122){
      if(!roomCode122.value.trim())roomCode122.removeAttribute('aria-invalid')
      else setAttr122(roomCode122,'aria-invalid',String(!validateRoomCode(roomCode122.value).ok))
    }
  }
  syncFieldInfo122()
  document.getElementById('room-code')?.addEventListener('input',()=>window.setTimeout(syncFieldInfo122,0))
  const commandGrid122=document.getElementById('command-grid')
  if(commandGrid122){
    const observer122=new MutationObserver(()=>syncFieldInfo122())
    observer122.observe(commandGrid122,{childList:true,subtree:true})
  }
  if(pauseHelp&&!pauseHelp.textContent?.includes('輸入欄位屬性資訊')){
    pauseHelp.textContent+='輸入欄位屬性資訊：稱呼欄位會讓瀏覽器記住暱稱、聊天欄位會自動大寫句首並檢查拼字，房號欄位自動轉大寫且打錯時會標記錯誤狀態，公開邀請顯示名稱按 Enter 完成輸入；下拉選單、勾選框、滑桿與檔案欄位都有欄位名稱，標籤與音量讀值都對應到正確欄位。這些只寫在欄位屬性裡，不會多出按鈕，也不會擋住戰場。'
  }
}

// 第 123 輪：標題階層、地標與裝飾圖示資訊正確化（只改
// main.ts，不新增按鈕）。原本主畫面只有遊戲名稱是標題，
// 選擇勢力、真人對戰、公開邀請、南海風雲錄、聊天室等
// 區塊標題只是一般文字，朗讀跳標題時找不到；整個遊戲也
// 沒有主要地標，勢力卡片的勾勾與角色圖、指令卡片圖示、
// 上方標誌圖等裝飾內容會被朗讀或可拖曳，干擾按鈕名稱。
// 本輪補齊：區塊標題寫明標題階層、遊戲根節點寫明主要
// 地標與語言方向、裝飾圖示標記隱藏且圖片不可拖曳。
// 全部本機屬性，不改版面、操作、平衡與同步格式；
// 上游版沒有這些元素時自動略過。
{
  const setAttr123=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncStructureInfo123=()=>{
    setAttr123(document.documentElement,'lang','zh-Hant')
    setAttr123(document.documentElement,'dir','ltr')
    const root123=document.getElementById('game-root')
    if(root123&&!root123.getAttribute('role')){
      root123.setAttribute('role','main')
      setAttr123(root123,'aria-label','標題與地標資訊：南海爭霸主要畫面，包含主畫面、戰場與下方操作列；公開邀請與另一邊共用同一套房間。')
    }
    const headings123:[string,string][]=[
      ['.faction-heading','2'],
      ['.network-heading','2'],
      ['.public-invite-heading>strong','3'],
      ['.history-heading>strong','3'],
      ['.chat-heading','2'],
      ['.selection-panel>.label','2'],
      ['.shared-online-bar>strong','2'],
      ['#room-share>span','3'],
    ]
    for(const [selector,level] of headings123){
      for(const el of Array.from(document.querySelectorAll(selector))){
        if(!el.getAttribute('role'))el.setAttribute('role','heading')
        setAttr123(el,'aria-level',level)
      }
    }
    const decorative123=[
      '.choice-check','.command-visual','.faction-portrait',
      '.mark>img','#play>span','.christmas-snow',
    ]
    for(const selector of decorative123){
      for(const el of Array.from(document.querySelectorAll(selector))){
        setAttr123(el,'aria-hidden','true')
        if(el instanceof HTMLImageElement){
          el.draggable=false
          if(!el.alt)el.alt=''
        }
      }
    }
    for(const img of Array.from(document.querySelectorAll('img'))){
      img.draggable=false
      if(!img.getAttribute('decoding'))img.setAttribute('decoding','async')
      const inButton123=Boolean(img.closest('button'))
      if(inButton123&&img.alt)setAttr123(img,'aria-hidden','true')
    }
    const shareLink123=document.getElementById('room-share-link')
    if(shareLink123){
      setAttr123(shareLink123,'rel','noopener')
      const code123=document.getElementById('room-share-code')?.textContent?.trim()??''
      setAttr123(shareLink123,'aria-label',`標題與地標資訊：加入連結${code123?`（房間 ${code123}）`:''}，把連結給朋友，朋友開啟後會自動填入房號，確認後按「加入房間」才連線；自己點不會加入房間。`)
    }
  }
  syncStructureInfo123()
  const watched123:Element[]=[]
  for(const selector of ['#command-grid','#faction-options','#selection-art','#room-share-code']){
    const el=document.querySelector(selector);if(el)watched123.push(el)
  }
  if(watched123.length){
    const observer123=new MutationObserver(()=>syncStructureInfo123())
    for(const el of watched123)observer123.observe(el,{childList:true,characterData:true,subtree:true})
  }
  if(pauseHelp&&!pauseHelp.textContent?.includes('標題與地標資訊')){
    pauseHelp.textContent+='標題與地標資訊：選擇勢力、真人對戰、公開邀請、南海風雲錄與聊天室等區塊標題都有標題階層，朗讀跳標題時找得到；整個遊戲是主要地標並寫明繁體中文。勢力卡片勾勾與角色圖、指令卡片圖示、上方標誌圖等裝飾內容不會被朗讀、圖片也不能拖曳，不會干擾按鈕名稱或操作，也不會多出按鈕擋住戰場。'
  }
}

// 第 124 輪：快捷鍵標記、目前選取與即時訊息完整朗讀資訊
// 正確化（只改 main.ts，不新增按鈕）。原本許多按鈕有鍵盤
// 快捷鍵（M 地圖、. 閒置拓荒者、H／Shift+H／P 行為、
// Esc 選單、重播 K／J／L／[／]、下方操作列上下方向鍵），
// 但沒有 aria-keyshortcuts，朗讀時聽不出可以按哪個鍵；
// 目前選取的勢力卡片與指令分頁只靠外觀與 aria-selected，
// 沒有 aria-current 標明「目前這個」；聊天室與聖誕禮物
// 按鈕沒有 aria-controls 連到它開合的面板；即時訊息區
// 沒有 aria-atomic，訊息只改一部分時可能只唸改動片段。
// 本輪補齊：快捷鍵標記寫明對應按鍵、目前選取同步
// aria-current、開合按鈕補 aria-controls、即時訊息區
// 整段朗讀。全部本機屬性，不改版面、操作、平衡與同步
// 格式；上游版沒有這些元素時自動略過。
{
  const setAttr124=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncShortcutInfo124=()=>{
    const shortcuts124:[string,string][]=[
      ['#minimap-toggle','M'],
      ['#minimap-collapse','M'],
      ['#idle-worker-toggle','.'],
      ['#menu-button','Escape'],
      ['#resume','Escape'],
      ['#bottom-hud-resize','ArrowUp ArrowDown'],
      ['#replay-toggle','K'],
      ['#replay-speed','[ ]'],
      ['#replay-seek','J L Shift+J Shift+L'],
      ['[data-behavior="attack"]','Shift+H'],
      ['[data-behavior="defense"]','H'],
      ['[data-behavior="patrol"]','P'],
    ]
    for(const [selector,keys] of shortcuts124){
      for(const el of Array.from(document.querySelectorAll(selector))){
        setAttr124(el,'aria-keyshortcuts',keys)
      }
    }
    const controls124:[string,string][]=[
      ['#chat-toggle','chat-panel'],
      ['#christmas-open-gift','christmas-gift-note'],
    ]
    for(const [selector,target] of controls124){
      for(const el of Array.from(document.querySelectorAll(selector))){
        if(document.getElementById(target))setAttr124(el,'aria-controls',target)
      }
    }
    for(const el of Array.from(document.querySelectorAll('.faction-choice,.command-tabs .tab'))){
      if(el.classList.contains('active'))setAttr124(el,'aria-current','true')
      else if(el.hasAttribute('aria-current'))el.removeAttribute('aria-current')
    }
    const atomic124=[
      '#toast','#hint','#network-status','#lobby-stage',
      '#opening-choice-summary','#network-quality',
      '#air-raid-banner','#nuclear-warning-banner',
      '#ceasefire-banner','#chat-notice','#prejoin-chat-status',
    ]
    for(const selector of atomic124){
      for(const el of Array.from(document.querySelectorAll(selector))){
        setAttr124(el,'aria-atomic','true')
      }
    }
  }
  syncShortcutInfo124()
  const watched124:Element[]=[]
  for(const selector of ['#command-grid','#faction-options','.command-tabs']){
    const el=document.querySelector(selector);if(el)watched124.push(el)
  }
  if(watched124.length){
    const observer124=new MutationObserver(()=>syncShortcutInfo124())
    for(const el of watched124)observer124.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:['class']})
  }
  if(pauseHelp&&!pauseHelp.textContent?.includes('快捷鍵標記資訊')){
    pauseHelp.textContent+='快捷鍵標記資訊：地圖開關（M）、閒置拓荒者（.）、選單（Esc）、攻擊／防禦／巡邏（Shift+H／H／P）、重播暫停與快轉倒退（K／J／L，Shift+J／L 跳 60 秒）、重播速度（[／]）與下方操作列把手（上下方向鍵）都標明對應按鍵，朗讀到按鈕時聽得到；目前選取的勢力與指令分頁會標明是目前這個，聊天室按鈕連到聊天面板；提示、警報與房間狀態等即時訊息會整段朗讀，不會只唸改動的片段，也不會多出按鈕擋住戰場。'
  }
}

// 第 125 輪：對話框開啟按鈕、日誌新增朗讀與清單忙碌狀態
// 資訊正確化（只改 main.ts，不新增按鈕）。原本聖誕彩蛋、
// 教學與共用線上對戰等開啟對話框的按鈕沒有 aria-haspopup
// 與 aria-controls，朗讀時聽不出按下會開出對話框、開的是
// 哪一塊；即時戰況、房間聊天與洽談日誌沒有 aria-relevant，
// 新增訊息時可能整段重唸；公開邀請與風雲錄清單更新完後
// aria-busy 被移除，朗讀時分不清「更新中」與「已更新完」。
// 本輪補齊：對話框開啟按鈕標明會開對話框並連到對應面板、
// 核能解鎖按鈕連到指令區、日誌只朗讀新增訊息、清單忙碌
// 狀態同步 true／false。全部本機屬性，不改版面、操作、
// 平衡與同步格式；上游版沒有這些元素時自動略過。
{
  const setAttr125=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncDialogLogInfo125=()=>{
    const dialogOpeners125:[string,string][]=[
      ['#christmas-easter-trigger','christmas-surprise'],
      ['#tutorial-start','tutorial-overlay'],
      ['#shared-online-open','shared-online'],
      ['#menu-button','pause'],
    ]
    for(const [selector,target] of dialogOpeners125){
      for(const el of Array.from(document.querySelectorAll(selector))){
        if(document.getElementById(target)){
          setAttr125(el,'aria-haspopup','dialog')
          setAttr125(el,'aria-controls',target)
        }
      }
    }
    const nuclearOpen125=document.getElementById('nuclear-era-open')
    if(nuclearOpen125&&document.getElementById('command-grid')){
      setAttr125(nuclearOpen125,'aria-controls','command-grid')
    }
    for(const selector of ['#battle-message-log','#chat-log','#prejoin-chat-log']){
      for(const el of Array.from(document.querySelectorAll(selector))){
        setAttr125(el,'aria-relevant','additions text')
      }
    }
    for(const selector of ['#public-invite-list','#public-match-list']){
      for(const el of Array.from(document.querySelectorAll(selector))){
        if(!el.hasAttribute('aria-busy'))setAttr125(el,'aria-busy','false')
      }
    }
  }
  syncDialogLogInfo125()
  const watched125:Element[]=[]
  for(const selector of ['#public-invite-list','#public-match-list']){
    const el=document.querySelector(selector);if(el)watched125.push(el)
  }
  if(watched125.length){
    const observer125=new MutationObserver(()=>syncDialogLogInfo125())
    for(const el of watched125)observer125.observe(el,{attributes:true,attributeFilter:['aria-busy']})
  }
  if(pauseHelp&&!pauseHelp.textContent?.includes('對話框開啟資訊')){
    pauseHelp.textContent+='對話框開啟資訊：聖誕彩蛋、實戰教學、共用線上對戰與戰場選單按鈕都標明按下會開出對話框、開的是哪一塊，朗讀到按鈕時聽得到；「查看核能解鎖」連到下方指令區，按下切到時代頁看解鎖條件，不會取消目前選取。即時戰況、房間聊天與洽談日誌只朗讀新增的訊息，不會整段重唸；房間聊天的新訊息仍由聊天通知提醒，不會唸兩次。公開邀請與南海風雲錄清單更新中與更新完都有忙碌狀態標記，分得清還在載入還是已經更新好，也不會多出按鈕擋住戰場。'
  }
}

// 第 126 輪：指令分頁面板、開合狀態、全螢幕與必填欄位
// 資訊正確化（只改 main.ts，不新增按鈕）。原本下方指令
// 分頁與指令區沒有 tab／tabpanel 關聯，朗讀時聽不出目前
// 分頁的內容是哪一塊；聊天室、即時戰況、地圖提示與加入
// 房間等開合按鈕的 aria-expanded 可能與面板實際開合不
// 一致（例如用 Esc 或通知按鈕開關時）；全螢幕按鈕沒有
// 按下狀態標記；房間代碼必填、暱稱可留空、聊天單行
// 輸入也沒有寫明。本輪補齊：分頁連到指令區並標明目前
// 分頁、開合按鈕狀態與面板同步、全螢幕按下狀態同步、
// 必填／可留空／單行欄位寫明。全部本機屬性，不改版面、
// 操作、平衡與同步格式；上游版沒有這些元素時自動略過。
{
  const setAttr126=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncTabPanelInfo126=()=>{
    const tablist=document.querySelector('.command-tabs')
    if(tablist)setAttr126(tablist,'aria-orientation','horizontal')
    const grid=document.getElementById('command-grid')
    let activeTabId=''
    for(const tab of Array.from(document.querySelectorAll('.command-tabs .tab'))){
      const key=(tab as HTMLElement).dataset.tab
      if(key&&!tab.id)tab.id=`command-tab-${key}`
      if(grid)setAttr126(tab,'aria-controls','command-grid')
      if(tab.classList.contains('active')&&tab.id)activeTabId=tab.id
    }
    if(grid){
      setAttr126(grid,'role','tabpanel')
      if(activeTabId)setAttr126(grid,'aria-labelledby',activeTabId)
    }
    const expandPairs126:[string,string][]=[
      ['#chat-toggle','chat-panel'],
      ['#battle-log-toggle','battle-message-log'],
      ['#map-help-toggle','map-help'],
      ['#join-room-open','join-room-panel'],
    ]
    for(const [selector,target] of expandPairs126){
      const button=document.querySelector(selector)
      const panel=document.getElementById(target)
      if(button&&panel){
        setAttr126(button,'aria-controls',target)
        setAttr126(button,'aria-expanded',String(!panel.classList.contains('hidden')))
      }
    }
    const fullscreenButton=document.getElementById('fullscreen')
    if(fullscreenButton)setAttr126(fullscreenButton,'aria-pressed',String(Boolean(document.fullscreenElement)))
    const required126:[string,string][]=[
      ['#room-code','true'],
      ['#player-nickname','false'],
      ['#invite-nickname','false'],
    ]
    for(const [selector,value] of required126){
      for(const el of Array.from(document.querySelectorAll(selector)))setAttr126(el,'aria-required',value)
    }
    for(const selector of ['#chat-input','#prejoin-chat-input']){
      for(const el of Array.from(document.querySelectorAll(selector)))setAttr126(el,'aria-multiline','false')
    }
  }
  syncTabPanelInfo126()
  const watched126:Element[]=[]
  for(const selector of ['.command-tabs','#chat-panel','#battle-message-log','#map-help','#join-room-panel']){
    const el=document.querySelector(selector);if(el)watched126.push(el)
  }
  if(watched126.length){
    const observer126=new MutationObserver(()=>syncTabPanelInfo126())
    for(const el of watched126)observer126.observe(el,{childList:true,subtree:true,attributes:true,attributeFilter:['class']})
  }
  document.addEventListener('fullscreenchange',syncTabPanelInfo126)
  if(pauseHelp&&!pauseHelp.textContent?.includes('分頁面板資訊')){
    pauseHelp.textContent+='分頁面板資訊：下方建造、訓練、時代、研究與市場分頁都連到指令區，朗讀時聽得出目前分頁的內容是哪一塊；聊天室、即時戰況、地圖操作提示與加入房間按鈕的開合狀態會與面板實際開合同步，用 Esc 或通知按鈕開關也不會對不上。全螢幕按鈕標明目前是否在全螢幕；房間代碼是必填，暱稱與邀請稱呼可留空，聊天與洽談輸入是單行，按 Enter 直接送出，也不會多出按鈕擋住戰場。'
  }
}

// 第 127 輪：對話框標題與說明關聯資訊正確化（只改
// main.ts，不新增按鈕）。原本整備等待、再戰提議、停戰
// 提議等對話框沒有 aria-labelledby／aria-describedby，
// 朗讀跳進對話框時聽不出標題與目前狀態；實戰教學只連
// 標題、沒連進度與步驟說明；共用線上對戰只靠 aria-label，
// 沒連到「房間只有一套」的說明；應邀挑戰的公平規則段落
// 也沒連進說明。本輪補齊：每個對話框連到自己的標題與
// 狀態／規則說明。全部本機屬性，不改版面、操作、平衡與
// 同步格式；上游版沒有這些元素時自動略過。
{
  const setAttr127=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const ensureId127=(el:Element|null,id:string)=>{
    if(el&&!el.id)el.id=id
    return el?.id??''
  }
  const syncDialogLabelInfo127=()=>{
    const battleGate127=document.getElementById('battle-gate')
    if(battleGate127){
      if(document.getElementById('battle-gate-title'))setAttr127(battleGate127,'aria-labelledby','battle-gate-title')
      const described127=['battle-gate-copy','battle-gate-detail'].filter(id=>document.getElementById(id))
      if(described127.length)setAttr127(battleGate127,'aria-describedby',described127.join(' '))
    }
    const promptPairs127:[string,string,string][]=[
      ['rematch-prompt','rematch-title','rematch-copy'],
      ['ceasefire-prompt','ceasefire-title','ceasefire-copy'],
    ]
    for(const [dialogId,titleId,copyId] of promptPairs127){
      const dialog=document.getElementById(dialogId)
      if(!dialog)continue
      const heading=dialog.querySelector('h2')
      if(ensureId127(heading,titleId))setAttr127(dialog,'aria-labelledby',titleId)
      if(document.getElementById(copyId))setAttr127(dialog,'aria-describedby',copyId)
    }
    const tutorial127=document.getElementById('tutorial-overlay')
    if(tutorial127){
      const described127=['tutorial-progress','tutorial-copy'].filter(id=>document.getElementById(id))
      if(described127.length)setAttr127(tutorial127,'aria-describedby',described127.join(' '))
    }
    const shared127=document.getElementById('shared-online')
    if(shared127){
      const heading=shared127.querySelector('.shared-online-bar strong')
      if(ensureId127(heading,'shared-online-title'))setAttr127(shared127,'aria-labelledby','shared-online-title')
      const note=document.querySelector('.shared-online-note')
      if(ensureId127(note,'shared-online-note'))setAttr127(shared127,'aria-describedby','shared-online-note')
    }
    const challenge127=document.getElementById('challenge-prompt')
    if(challenge127){
      const fairness=challenge127.querySelector('.challenge-card p:not(#challenge-copy)')
      const ids127=['challenge-copy']
      if(ensureId127(fairness,'challenge-fairness'))ids127.push('challenge-fairness')
      setAttr127(challenge127,'aria-describedby',ids127.filter(id=>document.getElementById(id)).join(' '))
    }
  }
  syncDialogLabelInfo127()
  if(pauseHelp&&!pauseHelp.textContent?.includes('對話框標題說明資訊')){
    pauseHelp.textContent+='對話框標題說明資訊：整備等待、再戰提議、停戰提議、實戰教學、共用線上對戰與應邀挑戰對話框都連到自己的標題與狀態／規則說明，朗讀跳進對話框時先聽得到這是什麼、目前狀態與按下按鈕的後果；共用線上對戰會連到「房間只有一套，公開邀請兩邊都看得到」的說明，⚔️ 線上對戰入口不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 128 輪：按鈕類型、停用狀態與表單／共用畫面資訊
// 正確化（只改 main.ts，不新增按鈕）。原本多數按鈕沒有
// 寫 type，放在表單裡時瀏覽器會當成送出按鈕，動態產生
// 的按鈕也一樣；按鈕、輸入欄與下拉選單被停用時只有
// disabled 屬性，朗讀不一定聽得出目前不能按；房間聊天與
// 洽談表單沒有名稱，朗讀跳進表單時聽不出是哪一塊；共用
// 線上對戰畫面（iframe）沒有朗讀標籤與來源政策標記。本輪
// 補齊：一般按鈕一律標明 type="button"（聊天／洽談的送出
// 按鈕保留 submit，晚出現的按鈕自動補齊）、停用狀態同步
// aria-disabled、兩個聊天表單補名稱與關閉自動完成、共用
// 線上對戰畫面補標籤與 referrerpolicy。全部本機屬性，不改
// 版面、操作、平衡與同步格式；上游版沒有這些元素時自動
// 略過，⚔️ 線上對戰入口不變。
{
  const setAttr128=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncButtonFormInfo128=()=>{
    for(const button of Array.from(document.querySelectorAll('button'))){
      if(!button.hasAttribute('type'))button.setAttribute('type','button')
    }
    for(const el of Array.from(document.querySelectorAll('button,input,select,textarea'))){
      const control=el as HTMLButtonElement|HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement
      setAttr128(el,'aria-disabled',String(Boolean(control.disabled)))
    }
    const formLabels128:[string,string][]=[
      ['chat-form','房間聊天送出表單：選收件對象、輸入訊息後按送出或 Enter'],
      ['prejoin-chat-form','公開邀請洽談送出表單：輸入訊息後按送出或 Enter，接受邀請後才真正加入'],
    ]
    for(const [id,label] of formLabels128){
      const form=document.getElementById(id)
      if(form){
        setAttr128(form,'aria-label',label)
        setAttr128(form,'autocomplete','off')
      }
    }
    const frame128=document.getElementById('shared-online-frame')
    if(frame128){
      setAttr128(frame128,'aria-label','南海爭霸線上對戰（共用房間）：公開邀請兩邊都看得到，加入別人房間在這個畫面操作')
      setAttr128(frame128,'referrerpolicy','strict-origin-when-cross-origin')
    }
  }
  syncButtonFormInfo128()
  const observer128=new MutationObserver(mutations=>{
    const relevant128=mutations.some(mutation=>
      mutation.type==='attributes'||
      Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
        (node.matches('button,input,select,textarea,form,iframe')||
         Boolean(node.querySelector('button,input,select,textarea,form,iframe')))))
    if(relevant128)syncButtonFormInfo128()
  })
  if(document.body)observer128.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']})
  if(pauseHelp&&!pauseHelp.textContent?.includes('按鈕類型停用資訊')){
    pauseHelp.textContent+='按鈕類型停用資訊：一般按鈕都標明是普通按鈕，不會被當成表單送出；只有房間聊天與洽談的「送出」是送出按鈕。按鈕、輸入欄與下拉選單被停用時，朗讀會同步聽到目前不能按／不能輸入，恢復可用也會同步。房間聊天與洽談表單有名稱，跳進表單就知道是哪一塊；共用線上對戰畫面標明公開邀請兩邊都看得到、加入別人房間在那個畫面操作，⚔️ 線上對戰入口不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 129 輪：圖片載入、畫布替代內容、勾選與計時資訊
// 正確化（只改 main.ts，不新增按鈕）。原本除主視覺與
// 勢力角色圖外，其他圖片沒有載入優先序，可能和主畫面
// 搶頻寬；戰場與 QR Code 畫布只有 aria-label，沒有
// role 與不支援畫布時的替代文字；勾選框勾選狀態只有
// 原生 checked，程式改值時朗讀不一定同步；對局時間
// 每秒更新但沒有計時器角色，朗讀可能被每秒打斷；
// 之後若有開新分頁的連結也沒有安全屬性。本輪補齊：
// 非主畫面圖片延後載入、畫布補角色與替代文字、勾選
// 狀態同步 aria-checked、對局時間標明計時器且不逐秒
// 朗讀、新分頁連結補 noopener／noreferrer。全部本機
// 屬性，不改版面、操作、平衡與同步格式；上游版沒有
// 這些元素時自動略過，⚔️ 線上對戰入口不變。
{
  const setAttr129=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncMediaInfo129=()=>{
    for(const img of Array.from(document.querySelectorAll('img'))){
      const priority129=img.getAttribute('fetchpriority')==='high'||Boolean(img.closest('.intro-art'))
      if(!img.getAttribute('loading'))img.setAttribute('loading',priority129?'eager':'lazy')
    }
    const canvasFallback129:[string,string][]=[
      ['world','南海爭霸戰場畫布：左鍵選取部隊與建築，右鍵下令移動或攻擊；小地圖與下方操作列可調整顯示。'],
      ['room-qr','房間加入 QR Code：朋友用手機掃描會開啟加入連結並自動填入房號，確認後按「加入房間」才連線。'],
    ]
    for(const [id,fallback] of canvasFallback129){
      const canvas129=document.getElementById(id)
      if(canvas129){
        setAttr129(canvas129,'role','img')
        if(!canvas129.textContent?.trim())canvas129.textContent=fallback
      }
    }
    for(const box of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'))){
      setAttr129(box,'aria-checked',box.indeterminate?'mixed':String(box.checked))
    }
    const time129=document.getElementById('time-label')
    if(time129){
      setAttr129(time129,'role','timer')
      setAttr129(time129,'aria-live','off')
    }
    for(const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]'))){
      const rel129=new Set((link.getAttribute('rel')??'').split(/\s+/).filter(Boolean))
      rel129.add('noopener');rel129.add('noreferrer')
      setAttr129(link,'rel',Array.from(rel129).join(' '))
    }
  }
  syncMediaInfo129()
  document.addEventListener('change',event=>{
    if(event.target instanceof HTMLInputElement&&event.target.type==='checkbox')syncMediaInfo129()
  })
  const observer129=new MutationObserver(mutations=>{
    const relevant129=mutations.some(mutation=>
      Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
        (node.matches('img,canvas,input[type="checkbox"],a[target="_blank"]')||
         Boolean(node.querySelector('img,canvas,input[type="checkbox"],a[target="_blank"]')))))
    if(relevant129)syncMediaInfo129()
  })
  if(document.body)observer129.observe(document.body,{childList:true,subtree:true})
  if(pauseHelp&&!pauseHelp.textContent?.includes('圖片畫布勾選資訊')){
    pauseHelp.textContent+='圖片畫布勾選資訊：主視覺與勢力角色圖優先載入，其他圖片延後載入，不會和主畫面搶頻寬；戰場與房間 QR Code 畫布有替代文字，不支援畫布時也看得到說明。公開邀戰、核能時代、音樂音效等勾選框的勾選狀態會同步朗讀；對局時間是計時器，不會每秒打斷朗讀，想知道時間時再讀即可。開新分頁的連結會補安全屬性，⚔️ 線上對戰入口不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 130 輪：隱藏狀態、房號錯誤關聯、唯讀欄位與滑桿
// 方向資訊正確化（只改 main.ts，不新增按鈕）。原本面板
// 與按鈕靠 hidden 類別隱藏時，只有畫面看不到，朗讀
// 屬性沒有同步，樣式失效時還可能被唸到；房號填錯時
// 只有 aria-invalid，錯誤說明在哪一塊沒有關聯；加入
// 連結等唯讀欄位只有 readonly，朗讀不一定聽得出不能
// 改；音量、鏡頭與介面大小等滑桿也沒有寫明是橫向
// 調整。本輪補齊：hidden 類別同步 aria-hidden（焦點在
// 裡面時先不標，避免朗讀跳掉）、房號錯誤以
// aria-errormessage 連到狀態說明、唯讀欄位同步
// aria-readonly、滑桿標明橫向。全部本機屬性，不改
// 版面、操作、平衡與同步格式；上游版沒有這些元素時
// 自動略過，⚔️ 線上對戰入口不變。
{
  const setAttr130=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncHidden130=(el:Element)=>{
    if(!(el instanceof HTMLElement))return
    if(el.classList.contains('hidden')){
      if(el.contains(document.activeElement))return
      setAttr130(el,'aria-hidden','true')
      el.dataset.round130Hidden='1'
    }else if(el.dataset.round130Hidden){
      el.removeAttribute('aria-hidden')
      delete el.dataset.round130Hidden
    }
  }
  const syncStateInfo130=()=>{
    for(const el of Array.from(document.querySelectorAll('.hidden,[data-round130-hidden]')))syncHidden130(el)
    const code130=document.getElementById('room-code')
    const status130=document.getElementById('network-status')
    if(code130&&status130){
      if(code130.getAttribute('aria-invalid')==='true')setAttr130(code130,'aria-errormessage','network-status')
      else code130.removeAttribute('aria-errormessage')
    }
    for(const field of Array.from(document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('textarea,input[type="text"],input[type="search"],input[type="url"],input:not([type])'))){
      setAttr130(field,'aria-readonly',String(field.readOnly))
    }
    for(const slider of Array.from(document.querySelectorAll('input[type="range"]'))){
      setAttr130(slider,'aria-orientation','horizontal')
    }
  }
  syncStateInfo130()
  document.addEventListener('focusin',()=>syncStateInfo130())
  const observer130=new MutationObserver(mutations=>{
    let relevant130=false
    for(const mutation of mutations){
      if(mutation.type==='attributes'){
        if(mutation.target instanceof Element)syncHidden130(mutation.target)
        if(mutation.attributeName==='aria-invalid'||mutation.attributeName==='readonly')relevant130=true
      }else if(Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
        (node.matches('.hidden,input,textarea')||Boolean(node.querySelector('.hidden,input,textarea'))))){
        relevant130=true
      }
    }
    if(relevant130)syncStateInfo130()
  })
  if(document.body)observer130.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-invalid','readonly']})
  if(pauseHelp&&!pauseHelp.textContent?.includes('隱藏狀態錯誤資訊')){
    pauseHelp.textContent+='隱藏狀態錯誤資訊：收起或隱藏的面板與按鈕，朗讀也會同步聽不到，顯示出來後自動恢復；焦點還在裡面時不會突然把朗讀關掉。房號填錯時，錯誤說明會和房號欄位連在一起，朗讀跳到欄位就知道錯在哪。加入連結等只能複製、不能修改的欄位會標明唯讀；音量、鏡頭速度與介面大小滑桿都是左右橫向調整。⚔️ 線上對戰入口不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 130 輪優先修復（使用者截圖回報下方操作列「這現在
// 拉不了」）：拖曳把手明顯好抓。改進版把手原本熱區只有
// 16px、金色小把手在操作列上緣外幾乎看不到（style.css
// 已改為 32px 熱區跨上緣上下、金色把手完整顯示在上緣
// 內側中央、z-index 30 高於三個面板）；上游版甚至沒有
// 把手元素與拖曳邏輯。本段在把手不存在時建立它並接上
// 拖曳（window 上聽 pointermove/up，capture 失效也能
// 拖）、雙擊還原與方向鍵，高度記住方式與改進版相同；
// 把手已存在時自動略過，不新增按鈕、不擋面板內容。
{
  const hud130=document.getElementById('bottom-hud')
  if(hud130&&!document.getElementById('bottom-hud-resize')){
    const handle130=document.createElement('div')
    handle130.id='bottom-hud-resize'
    handle130.setAttribute('role','separator')
    handle130.setAttribute('aria-orientation','horizontal')
    handle130.setAttribute('aria-label','下方操作列高度：上下拖曳調整，雙擊還原預設')
    handle130.title='上下拖曳調整下方操作列高度，雙擊還原'
    handle130.tabIndex=0
    hud130.prepend(handle130)
    const limits130=()=>({min:innerWidth<=600?150:118,max:Math.max(180,Math.round(innerHeight*.55))})
    const setHeight130=(px:number|null)=>{
      if(px===null){hud130.style.height='';hud130.style.maxHeight='';hud130.style.minHeight='';try{localStorage.removeItem('nanhai-bottom-hud-height-v1')}catch{}return}
      const{min,max}=limits130(),height=Math.round(Math.min(max,Math.max(min,px)))
      hud130.style.height=`${height}px`;hud130.style.maxHeight=`${height}px`;hud130.style.minHeight='0'
      handle130.setAttribute('aria-valuenow',String(height))
      try{localStorage.setItem('nanhai-bottom-hud-height-v1',String(height))}catch{}
    }
    try{const saved130=Number(localStorage.getItem('nanhai-bottom-hud-height-v1'));if(Number.isFinite(saved130)&&saved130>0)setHeight130(saved130)}catch{}
    let drag130:{startY:number;startHeight:number;scale:number;pointerId:number}|null=null
    handle130.addEventListener('pointerdown',event=>{
      const rect=hud130.getBoundingClientRect();if(rect.height<=0)return
      drag130={startY:event.clientY,startHeight:(hud130 as HTMLElement).offsetHeight,scale:rect.height/Math.max(1,(hud130 as HTMLElement).offsetHeight),pointerId:event.pointerId}
      try{handle130.setPointerCapture(event.pointerId)}catch{}
      event.preventDefault()
    })
    const move130=(event:PointerEvent)=>{
      if(!drag130||event.pointerId!==drag130.pointerId)return
      setHeight130(drag130.startHeight+(drag130.startY-event.clientY)/drag130.scale)
    }
    const end130=(event:PointerEvent)=>{if(drag130&&event.pointerId===drag130.pointerId)drag130=null}
    handle130.addEventListener('pointermove',move130)
    window.addEventListener('pointermove',move130)
    handle130.addEventListener('pointerup',end130)
    handle130.addEventListener('pointercancel',end130)
    window.addEventListener('pointerup',end130)
    window.addEventListener('pointercancel',end130)
    handle130.addEventListener('dblclick',()=>{setHeight130(null);toast('下方操作列高度已還原預設')})
    handle130.addEventListener('keydown',event=>{
      if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return
      event.preventDefault()
      setHeight130((hud130 as HTMLElement).offsetHeight+(event.key==='ArrowUp'?14:-14))
    })
  }
  if(pauseHelp&&!pauseHelp.textContent?.includes('操作列把手修復')){
    pauseHelp.textContent+='操作列把手修復：下方操作列上緣中央有一條金色把手，上下拖曳就能拉高或拉低操作列，雙擊還原預設，點選把手後用上下方向鍵也可以調整；把手只佔上緣一條，不會擋住面板內容或按鈕。'
  }
}

// 第 131 輪：詳細說明關聯、提示文字、輸入方向與房號
// 不翻譯資訊正確化（只改 main.ts，不新增按鈕）。原本
// 選取名稱、時代標籤與房號等元素旁邊都有詳細說明，
// 但朗讀跳到元素時不知道說明在哪一塊；輸入欄位的
// 提示文字只有畫面上看得到，朗讀不一定唸得出來；
// 暱稱與聊天輸入中英混排時方向固定由左到右；瀏覽器
// 自動翻譯整頁時，房號與加入連結可能被改掉而失效。
// 本輪補齊：aria-details 連到詳細說明、aria-placeholder
// 同步提示文字、文字欄位 dir="auto"、房號與加入連結
// translate="no"。全部本機屬性，不改版面、操作、平衡
// 與同步格式；上游版沒有這些元素時自動略過，⚔️ 線上
// 對戰入口、小地圖開關與操作列把手不變。
{
  const setAttr131=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const detailPairs131:[string,string][]=[
    ['selection-name','selection-detail'],
    ['era-label','battle-info'],
    ['room-code','network-status'],
    ['room-share-code','invite-visibility'],
    ['tutorial-title','tutorial-progress'],
  ]
  const syncDetailInfo131=()=>{
    if(!document.documentElement.lang)document.documentElement.lang='zh-Hant'
    for(const [from131,to131] of detailPairs131){
      const source131=document.getElementById(from131)
      if(source131&&document.getElementById(to131))setAttr131(source131,'aria-details',to131)
    }
    for(const field of Array.from(document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('textarea,input[type="text"],input[type="search"],input[type="url"],input:not([type])'))){
      if(field.placeholder)setAttr131(field,'aria-placeholder',field.placeholder)
      else field.removeAttribute('aria-placeholder')
      setAttr131(field,'dir','auto')
    }
    for(const id131 of ['room-code','room-share-code','room-share-link','room-share-url-copy']){
      setAttr131(document.getElementById(id131),'translate','no')
    }
  }
  syncDetailInfo131()
  const observer131=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('input,textarea')||Boolean(node.querySelector('input,textarea'))))))syncDetailInfo131()
  })
  if(document.body)observer131.observe(document.body,{childList:true,subtree:true})
  if(pauseHelp&&!pauseHelp.textContent?.includes('詳細說明關聯資訊')){
    pauseHelp.textContent+='詳細說明關聯資訊：選取名稱、時代標籤與房號旁邊的詳細說明，朗讀跳到該處就知道說明在哪一塊；輸入欄位的提示文字朗讀也聽得到。暱稱與聊天輸入中英混排時，文字方向會自動判斷；房號與加入連結不會被瀏覽器自動翻譯改掉，複製給朋友仍然有效。⚔️ 線上對戰入口、小地圖開關與操作列把手不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 132 輪：角色說明、清單歸屬、連結目的與圖片說明
// 資訊正確化（只改 main.ts，不新增按鈕）。原本下方
// 操作列把手、小地圖開關與戰場畫布只有一般角色，朗讀
// 聽不出這是什麼控件；指令分頁、聊天開關與即時戰況
// 開關所屬的面板在畫面其他位置，朗讀順序上看不出
// 歸屬；「加入連結」等連結文字太簡短，另開新分頁的
// 連結也沒寫明；晚出現的圖片若沒有替代文字，朗讀
// 可能唸出檔名；房號與暱稱欄位還可能被自動校正改字。
// 本輪補齊：aria-roledescription 寫明控件用途、
// aria-owns 連到所屬面板、連結補目的與另開新分頁
// 說明、無替代文字圖片標為裝飾、房號與暱稱關閉
// 自動校正。全部本機屬性，不改版面、操作、平衡與
// 同步格式；上游版沒有這些元素時自動略過，⚔️ 線上
// 對戰入口、小地圖開關與操作列把手（32px 熱區、
// 128px 金色把手、z-index 30）不變。
{
  const setAttr132=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncRoleInfo132=()=>{
    setAttr132(document.getElementById('bottom-hud-resize'),'aria-roledescription','下方操作列高度把手，可上下拖曳')
    setAttr132(document.getElementById('minimap-toggle'),'aria-roledescription','小地圖顯示開關')
    setAttr132(document.getElementById('world'),'aria-roledescription','戰場畫面')
    setAttr132(document.getElementById('room-qr'),'aria-roledescription','加入房間 QR Code')
    const ownsPairs132:[string,string][]=[
      ['chat-toggle','chat-panel'],
      ['battle-log-toggle','battle-message-log'],
    ]
    for(const [from132,to132] of ownsPairs132){
      const source132=document.getElementById(from132)
      if(source132&&document.getElementById(to132))setAttr132(source132,'aria-owns',to132)
    }
    const tabs132=document.querySelector('.command-tabs')
    if(tabs132&&document.getElementById('command-grid'))setAttr132(tabs132,'aria-owns','command-grid')
    for(const link132 of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))){
      const text132=(link132.textContent||'').trim()
      if(link132.id==='room-share-link')setAttr132(link132,'aria-label','加入連結：開啟後自動填入房號，確認後按加入房間')
      else if(link132.hasAttribute('download')&&text132&&!link132.getAttribute('aria-label'))setAttr132(link132,'aria-label',`${text132}（下載檔案）`)
      else if(link132.target==='_blank'&&text132&&!link132.getAttribute('aria-label'))setAttr132(link132,'aria-label',`${text132}（另開新分頁）`)
    }
    for(const img132 of Array.from(document.querySelectorAll<HTMLImageElement>('img:not([alt])'))){
      img132.alt=''
      setAttr132(img132,'aria-hidden','true')
    }
    for(const id132 of ['room-code','player-nickname','invite-nickname','room-share-url-copy']){
      const field132=document.getElementById(id132)
      setAttr132(field132,'autocorrect','off')
      setAttr132(field132,'spellcheck','false')
    }
  }
  syncRoleInfo132()
  const observer132=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('a,img,input')||Boolean(node.querySelector('a,img,input'))))))syncRoleInfo132()
  })
  if(document.body)observer132.observe(document.body,{childList:true,subtree:true})
  if(pauseHelp&&!pauseHelp.textContent?.includes('角色說明資訊')){
    pauseHelp.textContent+='角色說明資訊：下方操作列把手、小地圖開關與戰場畫面，朗讀會直接說出這是什麼控件；指令分頁、聊天與即時戰況開關所屬的面板也寫明歸屬。加入連結會寫明開啟後自動填入房號，另開新分頁或下載檔案的連結也會註明；房號與暱稱不會被自動校正改字。⚔️ 線上對戰入口、小地圖開關與操作列把手不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 133 輪：跳讀順序、單選群組、安全區與房號朗讀
// 資訊正確化（只改 main.ts，不新增按鈕）。原本朗讀
// 跳到選取名稱、時代標籤或小地圖開關時，下一步該
// 讀哪一塊沒有寫明；勢力、行為與指令分頁都是只能
// 選一個的群組，朗讀聽不出單選與排列方向；有瀏海
// 或圓角的手機畫面沒有安全區設定，操作列可能貼到
// 畫面邊緣；公開邀請、聊天與即時戰況清單是直向
// 排列但沒有寫明；房號是英文數字，朗讀可能用中文
// 發音唸錯。全部本機屬性，不改版面、操作、平衡與
// 同步格式；上游版沒有這些元素時自動略過，⚔️ 線上
// 對戰入口、小地圖開關與操作列把手（32px 熱區、
// 128px 金色把手、z-index 30）不變。
{
  const setAttr133=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncFlowInfo133=()=>{
    const flowPairs133:[string,string][]=[
      ['selection-name','command-context'],
      ['command-context','command-grid'],
      ['era-label','battle-log-toggle'],
      ['minimap-toggle','bottom-hud-resize'],
      ['chat-toggle','chat-input'],
      ['room-code','join-room'],
    ]
    for(const [from133,to133] of flowPairs133){
      const source133=document.getElementById(from133)
      if(source133&&document.getElementById(to133))setAttr133(source133,'aria-flowto',to133)
    }
    for(const id133 of ['faction-options','behavior-controls']){
      const group133=document.getElementById(id133)
      setAttr133(group133,'aria-multiselectable','false')
      setAttr133(group133,'aria-orientation','horizontal')
    }
    const tabs133=document.querySelector('.command-tabs')
    setAttr133(tabs133,'aria-multiselectable','false')
    setAttr133(tabs133,'aria-orientation','horizontal')
    const viewport133=document.querySelector('meta[name="viewport"]')
    if(viewport133){
      const content133=viewport133.getAttribute('content')||''
      if(!content133.includes('viewport-fit'))viewport133.setAttribute('content',`${content133}, viewport-fit=cover`)
    }
    for(const id133 of ['public-invites','chat-log','battle-message-log']){
      setAttr133(document.getElementById(id133),'aria-orientation','vertical')
    }
    for(const id133 of ['room-code','room-share-code','room-share-url-copy']){
      const field133=document.getElementById(id133)
      setAttr133(field133,'lang','en')
      setAttr133(field133,'dir','ltr')
    }
  }
  syncFlowInfo133()
  const observer133=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('input,ul,ol')||Boolean(node.querySelector('input,ul,ol'))))))syncFlowInfo133()
  })
  if(document.body)observer133.observe(document.body,{childList:true,subtree:true})
  if(pauseHelp&&!pauseHelp.textContent?.includes('跳讀順序資訊')){
    pauseHelp.textContent+='跳讀順序資訊：朗讀跳到選取名稱、時代標籤或小地圖開關時，下一步該讀哪一塊已經寫明；勢力、行為與指令分頁是只能選一個的群組，公開邀請、聊天與即時戰況清單是直向排列。有瀏海或圓角的手機會留安全區，操作列不會貼到畫面邊緣；房號用英文數字朗讀，不會唸錯。⚔️ 線上對戰入口、小地圖開關與操作列把手不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 134 輪：深色控件、單選角色、可捲動區與圖片優先序
// 資訊正確化（只改 main.ts，不新增按鈕）。原本下拉選單、
// 勾選框與捲軸可能用瀏覽器預設淺色，在深色畫面裡跳出
// 白底；勢力與行為都是只能選一個，但朗讀聽不出單選
// 角色與目前選了哪個；主畫面設定、聊天與邀請清單等
// 可捲動區用鍵盤 Tab 跳不到，沒滑鼠就捲不動；延後
// 載入的圖片也沒有低優先序標記。本輪補齊：深色
// color-scheme、勢力／行為單選角色與選取同步、
// 可捲動區可鍵盤聚焦、延後圖片低優先序。全部本機
// 屬性，不改版面、操作、平衡與同步格式；上游版沒有
// 這些元素時自動略過，⚔️ 線上對戰入口、小地圖開關
// 與操作列把手（32px 熱區、128px 金色把手、
// z-index 30）不變。
{
  const setAttr134=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncChoiceInfo134=()=>{
    document.documentElement.style.colorScheme='dark'
    if(!document.querySelector('meta[name="color-scheme"]')&&document.head){
      const meta134=document.createElement('meta')
      meta134.name='color-scheme'
      meta134.content='dark'
      document.head.append(meta134)
    }
    const factionGroup134=document.getElementById('faction-options')
    if(factionGroup134){
      setAttr134(factionGroup134,'role','radiogroup')
      if(!factionGroup134.getAttribute('aria-label'))setAttr134(factionGroup134,'aria-label','選擇你的勢力（只能選一個）')
      for(const button134 of Array.from(factionGroup134.querySelectorAll('.faction-choice'))){
        setAttr134(button134,'role','radio')
        setAttr134(button134,'aria-checked',String(button134.classList.contains('active')))
      }
    }
    const behaviorGroup134=document.getElementById('behavior-controls')
    if(behaviorGroup134){
      setAttr134(behaviorGroup134,'role','group')
      if(!behaviorGroup134.getAttribute('aria-label'))setAttr134(behaviorGroup134,'aria-label','作戰行為（攻擊、防禦、巡邏只能選一個）')
      for(const button134 of Array.from(behaviorGroup134.querySelectorAll('[data-behavior]'))){
        setAttr134(button134,'role','radio')
        setAttr134(button134,'aria-checked',String(button134.classList.contains('active')))
      }
    }
    const scrollRegions134:[string,string][]=[
      ['.intro-panel','主畫面設定（可上下捲動）'],
      ['#chat-log','房間聊天訊息（可上下捲動）'],
      ['#prejoin-chat-log','洽談訊息（可上下捲動）'],
      ['#battle-message-log','即時戰況訊息（可上下捲動）'],
      ['#public-invite-list','公開邀請清單（可上下捲動）'],
      ['#public-match-list','南海風雲錄清單（可上下捲動）'],
      ['#room-roster','房間席位狀態（可上下捲動）'],
    ]
    for(const [selector134,label134] of scrollRegions134){
      const region134=document.querySelector<HTMLElement>(selector134)
      if(!region134)continue
      if(!region134.hasAttribute('tabindex'))region134.tabIndex=0
      if(!region134.getAttribute('aria-label'))setAttr134(region134,'aria-label',label134)
    }
    for(const img134 of Array.from(document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]'))){
      if(!img134.getAttribute('fetchpriority'))img134.setAttribute('fetchpriority','low')
    }
  }
  syncChoiceInfo134()
  const observer134=new MutationObserver(mutations=>{
    const relevant134=mutations.some(mutation=>
      (mutation.type==='attributes'&&mutation.target instanceof Element&&
        (mutation.target.matches('.faction-choice,[data-behavior]')))||
      Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
        (node.matches('img,.faction-choice,[data-behavior]')||
         Boolean(node.querySelector('img,.faction-choice,[data-behavior]')))))
    if(relevant134)syncChoiceInfo134()
  })
  if(document.body)observer134.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']})
  if(pauseHelp&&!pauseHelp.textContent?.includes('深色控件與單選角色資訊')){
    pauseHelp.textContent+='深色控件與單選角色資訊：下拉選單、勾選框與捲軸會用深色顯示，不會在深色畫面裡跳出白底。勢力與作戰行為是只能選一個的單選群組，朗讀會說出目前選了哪個；主畫面設定、聊天、洽談、即時戰況、公開邀請、風雲錄與房間席位等可捲動區，用鍵盤 Tab 也跳得到、捲得動。延後載入的圖片是低優先序，不會和主畫面搶頻寬。⚔️ 線上對戰入口、小地圖開關與操作列把手不變，也不會多出按鈕擋住戰場。'
  }
}

// 第 135 輪：圖片來源、外部連結、檔案單選與輸入自動修正
// 資訊正確化（只改 main.ts，不新增按鈕）。使用者確認戰場
// 選單保持目前樣子就好，本輪完全避開戰場選單：不改它的
// 版面外觀、不加按鈕、不追加說明文字，選單內的滑桿與
// 下拉也不碰。原本圖片沒有來源政策、開新分頁連結朗讀
// 聽不出會開新分頁、檔案欄位沒有寫明一次只能選一個、
// 暱稱與房號在手機上可能被自動修正改掉。本輪補齊：
// 圖片 referrerpolicy、外部連結新分頁朗讀、檔案單選、
// 暱稱／房號／連結欄位關閉自動修正、共用畫面名稱。
// 全部本機屬性，不改版面、操作、平衡與同步格式；
// 上游版沒有這些元素時自動略過，⚔️ 線上對戰入口、
// 小地圖開關與操作列把手（32px 熱區、128px 金色把手、
// z-index 30）不變。
{
  const setAttr135=(el:Element|null,name:string,value:string)=>{
    if(el&&el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const inPause135=(el:Element)=>Boolean(el.closest('#pause'))
  const syncPrivacyInfo135=()=>{
    for(const img135 of Array.from(document.querySelectorAll<HTMLImageElement>('img'))){
      if(inPause135(img135))continue
      if(!img135.getAttribute('referrerpolicy'))img135.setAttribute('referrerpolicy','no-referrer')
    }
    for(const link135 of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[target="_blank"]'))){
      if(inPause135(link135))continue
      const label135=link135.getAttribute('aria-label')||link135.textContent?.trim()||''
      if(label135&&!label135.includes('開新分頁'))setAttr135(link135,'aria-label',`${label135}（開新分頁）`)
    }
    for(const file135 of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))){
      if(inPause135(file135))continue
      file135.removeAttribute('multiple')
      setAttr135(file135,'aria-multiselectable','false')
    }
    for(const id135 of ['player-nickname','invite-nickname','room-code','room-share-url-copy']){
      const field135=document.getElementById(id135)
      if(field135&&!inPause135(field135))setAttr135(field135,'autocorrect','off')
    }
    const frame135=document.getElementById('shared-online-frame')
    if(frame135)setAttr135(frame135,'name','shared-online-frame')
  }
  syncPrivacyInfo135()
  const observer135=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('img,a,input')||Boolean(node.querySelector('img,a,input'))))))syncPrivacyInfo135()
  })
  if(document.body)observer135.observe(document.body,{childList:true,subtree:true})
}

// 第 136 輪：圖片解碼、拖曳幽影、表單驗證泡泡、下拉
// 選項狀態與加入連結全選資訊正確化（只改 main.ts，
// 不新增按鈕）。使用者確認戰場選單保持截圖樣子就好，
// 本輪完全避開戰場選單（#pause）：不改版面外觀、
// 不加按鈕、不追加說明，選單內滑桿與下拉不碰。
// 原本圖片解碼可能卡住主畫面、按住按鈕或連結拖曳會
// 出現拖曳幽影干擾操作、聊天表單可能跳瀏覽器驗證
// 泡泡、下拉選項朗讀聽不出目前選了哪個、加入連結
// 手動複製要自己全選。本輪補齊：圖片 decoding=async、
// 連結與按鈕 draggable=false、聊天與洽談表單
// novalidate、下拉選項 aria-selected 同步、加入連結
// 欄位點一下自動全選。全部本機屬性與小行為，不改
// 版面、平衡與同步格式；上游版沒有這些元素時自動
// 略過，⚔️ 線上對戰入口、小地圖開關與操作列把手
// （32px 熱區、128px 金色把手、z-index 30）不變。
{
  const inPause136=(el:Element)=>Boolean(el.closest('#pause'))
  const syncSelect136=(select136:HTMLSelectElement)=>{
    if(inPause136(select136))return
    for(const option136 of Array.from(select136.options)){
      const selected136=option136.selected?'true':'false'
      if(option136.getAttribute('aria-selected')!==selected136)option136.setAttribute('aria-selected',selected136)
    }
  }
  const syncDragInfo136=()=>{
    for(const img136 of Array.from(document.querySelectorAll<HTMLImageElement>('img'))){
      if(inPause136(img136))continue
      if(!img136.getAttribute('decoding'))img136.setAttribute('decoding','async')
      if(img136.getAttribute('draggable')!=='false')img136.setAttribute('draggable','false')
    }
    for(const el136 of Array.from(document.querySelectorAll<HTMLElement>('a,button'))){
      if(inPause136(el136))continue
      if(el136.getAttribute('draggable')!=='false')el136.setAttribute('draggable','false')
    }
    for(const form136 of Array.from(document.querySelectorAll<HTMLFormElement>('form'))){
      if(inPause136(form136))continue
      if(!form136.hasAttribute('novalidate'))form136.setAttribute('novalidate','')
    }
    for(const select136 of Array.from(document.querySelectorAll<HTMLSelectElement>('select')))syncSelect136(select136)
    const copy136=document.getElementById('room-share-url-copy') as HTMLInputElement|null
    if(copy136&&!inPause136(copy136)&&copy136.dataset.selectAll136!=='1'){
      copy136.dataset.selectAll136='1'
      copy136.addEventListener('click',()=>{try{copy136.select()}catch{}})
      copy136.addEventListener('focus',()=>{try{copy136.select()}catch{}})
    }
  }
  syncDragInfo136()
  document.addEventListener('change',event=>{
    const target136=event.target
    if(target136 instanceof HTMLSelectElement)syncSelect136(target136)
  },true)
  const observer136=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('img,a,button,form,select')||Boolean(node.querySelector('img,a,button,form,select'))))))syncDragInfo136()
  })
  if(document.body)observer136.observe(document.body,{childList:true,subtree:true})
}


// 第 137 輪：折疊區展開狀態、下載連結、圖片尺寸提示、
// 共用畫面載入與音量讀值朗讀資訊正確化（只改 main.ts，
// 不新增按鈕）。使用者確認戰場選單保持截圖樣子就好，
// 本輪完全避開戰場選單（#pause）：不改版面外觀、
// 不加按鈕、不追加說明，選單內滑桿與下拉不碰。
// 原本地圖／進階設定折疊區朗讀聽不出目前展開還是收起、
// 存檔與重播下載連結沒有標明是下載檔案、主視覺圖片
// 有 srcset 卻沒有 sizes 提示、共用線上對戰畫面沒有
// 寫明立即載入與全螢幕、音量讀值可能被反覆朗讀。
// 本輪補齊：折疊標題 aria-expanded 同步並指向折疊區、
// 下載連結 rel 與朗讀標籤、srcset 圖片 sizes、共用
// 畫面 loading 與 allowfullscreen、音量讀值不即時朗讀。
// 全部本機屬性，不改版面、平衡與同步格式；上游版
// 沒有這些元素時自動略過，⚔️ 線上對戰入口、小地圖
// 開關與操作列把手（32px 熱區、128px 金色把手、
// z-index 30）不變。
{
  const inPause137=(el:Element)=>Boolean(el.closest('#pause'))
  const setAttr137=(el:Element,name:string,value:string)=>{
    if(el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncDetails137=(details137:HTMLDetailsElement)=>{
    if(inPause137(details137))return
    const summary137=details137.querySelector(':scope > summary')
    if(!summary137)return
    setAttr137(summary137,'aria-expanded',details137.open?'true':'false')
    if(details137.id)setAttr137(summary137,'aria-controls',details137.id)
  }
  const syncFoldInfo137=()=>{
    for(const details137 of Array.from(document.querySelectorAll<HTMLDetailsElement>('details')))syncDetails137(details137)
    for(const link137 of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[download]'))){
      if(inPause137(link137))continue
      const rel137=new Set((link137.getAttribute('rel')||'').split(/\s+/).filter(Boolean))
      rel137.add('noopener');rel137.add('noreferrer')
      setAttr137(link137,'rel',Array.from(rel137).join(' '))
      const label137=link137.getAttribute('aria-label')||link137.textContent?.trim()||''
      if(label137&&!label137.includes('下載'))setAttr137(link137,'aria-label',`${label137}（下載檔案）`)
    }
    for(const img137 of Array.from(document.querySelectorAll<HTMLImageElement>('img[srcset]'))){
      if(inPause137(img137))continue
      if(!img137.getAttribute('sizes'))img137.setAttribute('sizes','100vw')
    }
    const frame137=document.getElementById('shared-online-frame')
    if(frame137&&!inPause137(frame137)){
      setAttr137(frame137,'loading','eager')
      if(!frame137.hasAttribute('allowfullscreen'))frame137.setAttribute('allowfullscreen','')
    }
    for(const output137 of Array.from(document.querySelectorAll<HTMLOutputElement>('output'))){
      if(inPause137(output137))continue
      setAttr137(output137,'aria-live','off')
    }
  }
  syncFoldInfo137()
  document.addEventListener('toggle',event=>{
    const target137=event.target
    if(target137 instanceof HTMLDetailsElement)syncDetails137(target137)
  },true)
  const observer137=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('details,a,img,output,iframe')||Boolean(node.querySelector('details,a,img,output,iframe'))))))syncFoldInfo137()
  })
  if(document.body)observer137.observe(document.body,{childList:true,subtree:true})
}


// 第 138 輪：共用畫面複製權限、中文站連結語言、
// 圖片載入失敗與外部連結來源資訊正確化（只改 main.ts，
// 不新增按鈕）。使用者確認戰場選單保持截圖樣子就好，
// 本輪完全避開戰場選單（#pause）：不改版面外觀、
// 不加按鈕、不追加說明，選單內滑桿與下拉不碰。
// 原本共用線上對戰畫面只允許全螢幕，裡面按複製房號
// 可能被瀏覽器擋下；連到中文站的連結沒有標明語言；
// 圖片載入失敗時裝飾圖會留下破圖圖示、有意義的圖
// 也不知道是什麼；外部連結會送出完整來源網址。
// 本輪補齊：共用畫面允許寫入剪貼簿、已知中文站
// 連結標明 zh-Hant、裝飾圖失敗自動隱藏、有意義的
// 圖失敗保留替代文字說明、外部連結不送來源網址。
// 全部本機屬性，不改版面、平衡與同步格式；上游版
// 沒有這些元素時自動略過，⚔️ 線上對戰入口、小地圖
// 開關與操作列把手（32px 熱區、128px 金色把手、
// z-index 30）不變。
{
  const inPause138=(el:Element)=>Boolean(el.closest('#pause'))
  const setAttr138=(el:Element,name:string,value:string)=>{
    if(el.getAttribute(name)!==value)el.setAttribute(name,value)
  }
  const syncShareInfo138=()=>{
    const frame138=document.getElementById('shared-online-frame')
    if(frame138&&!inPause138(frame138)){
      const allow138=new Set((frame138.getAttribute('allow')||'').split(';').map(part=>part.trim()).filter(Boolean))
      allow138.add('fullscreen');allow138.add('clipboard-write')
      setAttr138(frame138,'allow',Array.from(allow138).join('; '))
    }
    for(const link138 of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))){
      if(inPause138(link138))continue
      let url138:URL
      try{url138=new URL(link138.href,location.href)}catch{continue}
      if(url138.protocol!=='https:'&&url138.protocol!=='http:')continue
      if(url138.hostname==='polik18.github.io'||url138.hostname==='meps110194.github.io'){
        if(!link138.getAttribute('hreflang'))link138.setAttribute('hreflang','zh-Hant')
      }
      if(url138.origin!==location.origin&&!link138.hasAttribute('download')){
        if(!link138.getAttribute('referrerpolicy'))link138.setAttribute('referrerpolicy','no-referrer')
      }
    }
  }
  syncShareInfo138()
  document.addEventListener('error',event=>{
    const target138=event.target
    if(!(target138 instanceof HTMLImageElement)||inPause138(target138))return
    const alt138=(target138.getAttribute('alt')||'').trim()
    if(!alt138){
      target138.dataset.loadFailed138='decorative'
      target138.style.display='none'
    }else{
      target138.dataset.loadFailed138='described'
      if(!target138.title)target138.title=alt138
      if(!target138.getAttribute('aria-label'))target138.setAttribute('aria-label',alt138)
    }
  },true)
  const observer138=new MutationObserver(mutations=>{
    if(mutations.some(mutation=>Array.from(mutation.addedNodes).some(node=>node instanceof Element&&
      (node.matches('a,iframe')||Boolean(node.querySelector('a,iframe'))))))syncShareInfo138()
  })
  if(document.body)observer138.observe(document.body,{childList:true,subtree:true})
}



// 第 139 輪優先修復：下方操作列拖曳把手明顯可見、
// 整條上緣可拖（只改 main.ts＋style.css，不新增按鈕）。
// 使用者再次截圖回報下方操作列拉不了、上緣中央完全
// 看不到金色把手。查證原因：第 130 輪把手只有 8px
// 高、貼在操作列最上緣下 3px 的透明漸層帶上，太薄
// 太靠邊，截圖縮小或介面縮放（zoom）時幾乎看不見；
// 熱區大半在操作列外（top:-20px），使用者自然往
// 操作列裡面抓就抓不到；先前拖到最高高度又被記住，
// 一開始就在最高、往上拉不會再變高，看起來像拉不了。
// 本輪修復：把手改到操作列「裡面」上緣（top:0），
// 整條上緣 30px 都能拖，金色橫條加寬到 220px、
// 加高到 20px 並寫明「↕ 拖曳拉高／拉低」，置於三個
// 面板上方中央，z-index 999 且移到操作列最後一個
// 子元素，不被 overflow／zoom／面板裁掉或遮住；
// 熱區只佔上緣 30px（分頁在 35px 以下），不擋按鈕
// 與分頁點擊。拖曳上下真的改變高度（window 上聽
// pointermove/up，指標移出也有效）；若記住的高度
// 已在最高，第一次載入自動降回約七成，往上拉能
// 明顯變高。戰場選單（#pause）完全不動；⚔️ 線上
// 對戰入口與小地圖開關不變，不改平衡與同步格式。
{
  const hud139=document.getElementById('bottom-hud')
  if(hud139){
    let handle139=document.getElementById('bottom-hud-resize')
    const created139=!handle139
    if(!handle139){
      handle139=document.createElement('div')
      handle139.id='bottom-hud-resize'
    }
    handle139.classList.remove('hidden')
    handle139.setAttribute('role','separator')
    handle139.setAttribute('aria-orientation','horizontal')
    handle139.setAttribute('aria-label','下方操作列高度：上下拖曳金色橫條調整，雙擊還原預設')
    handle139.setAttribute('title','上下拖曳調整下方操作列高度，雙擊還原')
    if(!handle139.hasAttribute('tabindex'))handle139.tabIndex=0
    hud139.appendChild(handle139)
    const limits139=()=>({min:innerWidth<=600?150:118,max:Math.max(180,Math.round(innerHeight*.55))})
    const setHeight139=(px:number|null)=>{
      if(px===null){
        hud139.style.height='';hud139.style.maxHeight='';hud139.style.minHeight=''
        try{localStorage.removeItem('nanhai-bottom-hud-height-v1')}catch{}
        return
      }
      const{min,max}=limits139(),height=Math.round(Math.min(max,Math.max(min,px)))
      hud139.style.height=`${height}px`;hud139.style.maxHeight=`${height}px`;hud139.style.minHeight='0'
      handle139!.setAttribute('aria-valuenow',String(height))
      handle139!.setAttribute('aria-valuemin',String(min))
      handle139!.setAttribute('aria-valuemax',String(max))
      try{localStorage.setItem('nanhai-bottom-hud-height-v1',String(height))}catch{}
    }
    try{
      if(!localStorage.getItem('nanhai-hud-handle139')){
        const saved139=Number(localStorage.getItem('nanhai-bottom-hud-height-v1'))
        const{max}=limits139()
        if(Number.isFinite(saved139)&&saved139>=max-2)setHeight139(Math.round(max*.7))
        localStorage.setItem('nanhai-hud-handle139','1')
      }
    }catch{}
    let drag139:{startY:number;startHeight:number;scale:number;pointerId:number}|null=null
    handle139.addEventListener('pointerdown',event=>{
      const rect139=hud139.getBoundingClientRect()
      if(rect139.height<=0)return
      drag139={startY:event.clientY,startHeight:hud139.offsetHeight,scale:rect139.height/Math.max(1,hud139.offsetHeight),pointerId:event.pointerId}
      handle139!.classList.add('dragging139')
      try{handle139!.setPointerCapture(event.pointerId)}catch{}
      event.preventDefault()
    })
    const move139=(event:PointerEvent)=>{
      if(!drag139||event.pointerId!==drag139.pointerId)return
      setHeight139(drag139.startHeight+(drag139.startY-event.clientY)/drag139.scale)
    }
    const end139=(event:PointerEvent)=>{
      if(drag139&&event.pointerId===drag139.pointerId){drag139=null;handle139!.classList.remove('dragging139')}
    }
    window.addEventListener('pointermove',move139)
    window.addEventListener('pointerup',end139)
    window.addEventListener('pointercancel',end139)
    if(created139){
      handle139.addEventListener('dblclick',()=>setHeight139(null))
      handle139.addEventListener('keydown',event=>{
        if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return
        event.preventDefault()
        setHeight139(hud139.offsetHeight+(event.key==='ArrowUp'?14:-14))
      })
    }
  }
}

// 第 140 輪：跨分頁與返回頁面設定同步、視窗縮小操作列
// 不超高、電話號碼誤判與連結追蹤資訊正確化（只改
// main.ts，不新增按鈕）。原本在另一個分頁改了操作列
// 高度、小地圖顯示或暱稱，這個分頁不會跟著變，用上一頁
// 返回（bfcache）也可能看到舊設定；視窗變矮或手機轉向
// 後，記住的操作列高度可能超過畫面 55% 擋住戰場；
// iPhone 可能把房號或數字誤判成電話號碼變成連結；
// 連結若帶 ping 追蹤屬性會另外送出點擊紀錄。本輪補齊：
// storage／pageshow／回到前景時同步操作列高度（夾在
// 可拉範圍、清除時還原預設）、小地圖顯示與暱稱
// （正在輸入暱稱時不打斷）；視窗縮小時把操作列高度
// 夾回最高 55%；補 format-detection 與手機全螢幕
// meta；移除連結 ping 追蹤屬性。第 139 輪把手修復
// （操作列裡面 220px 金色橫條、整條上緣可拖）完全
// 保留；戰場選單（#pause）完全不動，⚔️ 線上對戰
// 入口與小地圖開關不變，不改平衡與同步格式；上游版
// 沒有這些元素時自動略過。
{
  const inPause140=(el:Element)=>Boolean(el.closest('#pause'))
  const hud140=document.getElementById('bottom-hud')
  const limits140=()=>({min:innerWidth<=600?150:118,max:Math.max(180,Math.round(innerHeight*.55))})
  const applyHudHeight140=(raw:string|null)=>{
    if(!hud140)return
    const handle140=document.getElementById('bottom-hud-resize')
    if(raw===null||raw===''){
      hud140.style.height='';hud140.style.maxHeight='';hud140.style.minHeight=''
      return
    }
    const value140=Number.parseFloat(raw)
    if(!Number.isFinite(value140)||value140<=0)return
    const{min,max}=limits140()
    const height140=Math.round(Math.min(max,Math.max(min,value140)))
    hud140.style.height=`${height140}px`;hud140.style.maxHeight=`${height140}px`;hud140.style.minHeight='0'
    if(handle140){
      handle140.setAttribute('aria-valuemin',String(min))
      handle140.setAttribute('aria-valuemax',String(max))
      handle140.setAttribute('aria-valuenow',String(height140))
    }
  }
  const syncMinimap140=(raw:string|null)=>{
    if(raw===null)return
    const want140=raw==='1'
    const toggle140=document.getElementById('minimap-toggle') as HTMLButtonElement|null
    if(toggle140){
      if((toggle140.getAttribute('aria-pressed')==='true')!==want140)toggle140.click()
      return
    }
    const collapse140=document.getElementById('minimap-collapse') as HTMLButtonElement|null
    if(collapse140&&(collapse140.classList.contains('minimap-shown'))!==want140)collapse140.click()
  }
  const syncNickname140=(raw:string|null)=>{
    const input140=document.getElementById('player-nickname') as HTMLInputElement|null
    if(!input140||document.activeElement===input140)return
    const value140=(raw??'').slice(0,16)
    if(input140.value!==value140)input140.value=value140
  }
  const syncFromStorage140=()=>{
    try{
      applyHudHeight140(localStorage.getItem('nanhai-bottom-hud-height-v1'))
      syncMinimap140(localStorage.getItem('nanhai-minimap-visible-v2'))
      syncNickname140(localStorage.getItem('nanhai-player-nickname'))
    }catch{}
  }
  window.addEventListener('storage',event140=>{
    if(event140.key==='nanhai-bottom-hud-height-v1')applyHudHeight140(event140.newValue)
    else if(event140.key==='nanhai-minimap-visible-v2')syncMinimap140(event140.newValue)
    else if(event140.key==='nanhai-player-nickname')syncNickname140(event140.newValue)
    else if(event140.key===null)syncFromStorage140()
  })
  window.addEventListener('pageshow',syncFromStorage140)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncFromStorage140()})
  window.addEventListener('resize',()=>{
    if(hud140&&hud140.style.height)applyHudHeight140(hud140.style.height)
  })
  for(const[name140,content140]of[
    ['format-detection','telephone=no'],
    ['mobile-web-app-capable','yes'],
    ['apple-mobile-web-app-capable','yes'],
  ]as const){
    if(!document.querySelector(`meta[name="${name140}"]`)){
      const meta140=document.createElement('meta')
      meta140.name=name140;meta140.content=content140
      document.head.appendChild(meta140)
    }
  }
  const syncLinks140=()=>{
    document.querySelectorAll<HTMLAnchorElement>('a[ping]').forEach(link140=>{
      if(!inPause140(link140))link140.removeAttribute('ping')
    })
  }
  syncLinks140()
  const observer140=new MutationObserver(mutations140=>{
    if(mutations140.some(mutation140=>Array.from(mutation140.addedNodes).some(node140=>node140 instanceof Element&&
      (node140.matches('a[ping]')||Boolean(node140.querySelector('a[ping]'))))))syncLinks140()
  })
  if(document.body)observer140.observe(document.body,{childList:true,subtree:true})
}

// 第 141 輪：預連線共用服務、圖片尺寸防跳動、隱藏面板
// 不可操作、Tab 順序與影音預載資訊正確化（只改
// main.ts，不新增按鈕）。原本按線上對戰才開始連訊號
// 伺服器與共用房間網站，第一次開啟要等連線；圖片載入
// 前沒有尺寸，載入後版面會跳一下；用 hidden 藏起來的
// 面板裡按鈕仍可能被 Tab 或點擊碰到；tabindex 大於 0
// 會打亂 Tab 順序；影音元素可能一進頁面就整段下載。
// 本輪補齊：preconnect／dns-prefetch 訊號伺服器與
// polik18 共用網站；圖片載入後補 width／height；
// [hidden] 元素同步 inert；tabindex>0 改回 0；影音
// preload=metadata。第 139 輪把手修復（操作列裡面
// 220px 金色橫條、整條上緣可拖）完全保留；戰場選單
// （#pause）完全不動，⚔️ 線上對戰入口與小地圖開關
// 不變，不改平衡與同步格式；上游版沒有這些元素時
// 自動略過。
{
  const inPause141=(el:Element)=>Boolean(el.closest('#pause'))
  for(const href141 of[
    'https://nanhai-conquest-signal.vote-platform-api.workers.dev',
    'https://polik18.github.io',
  ]){
    for(const rel141 of['preconnect','dns-prefetch']){
      if(document.querySelector(`link[rel="${rel141}"][href="${href141}"]`))continue
      const link141=document.createElement('link')
      link141.rel=rel141;link141.href=href141
      if(rel141==='preconnect')link141.crossOrigin='anonymous'
      document.head.appendChild(link141)
    }
  }
  const sync141=()=>{
    document.querySelectorAll<HTMLImageElement>('img').forEach(img141=>{
      if(inPause141(img141))return
      const setSize141=()=>{
        if(img141.naturalWidth>0&&!img141.hasAttribute('width'))
          img141.setAttribute('width',String(img141.naturalWidth))
        if(img141.naturalHeight>0&&!img141.hasAttribute('height'))
          img141.setAttribute('height',String(img141.naturalHeight))
      }
      if(img141.complete)setSize141()
      else img141.addEventListener('load',setSize141,{once:true})
    })
    document.querySelectorAll<HTMLElement>('[hidden]').forEach(el141=>{
      if(!inPause141(el141))el141.inert=true
    })
    document.querySelectorAll<HTMLElement>('[tabindex]').forEach(el141=>{
      if(!inPause141(el141)&&el141.tabIndex>0)el141.tabIndex=0
    })
    document.querySelectorAll<HTMLMediaElement>('audio,video').forEach(media141=>{
      if(!inPause141(media141)&&!media141.hasAttribute('preload'))
        media141.preload='metadata'
    })
    document.querySelectorAll<HTMLInputElement>('input').forEach(input141=>{
      if(!inPause141(input141)&&!input141.hasAttribute('aria-autocomplete'))
        input141.setAttribute('aria-autocomplete','none')
    })
  }
  sync141()
  const observer141=new MutationObserver(mutations141=>{
    if(mutations141.some(mutation141=>
      mutation141.type==='attributes'||
      Array.from(mutation141.addedNodes).some(node141=>node141 instanceof Element&&
        (node141.matches('img,[hidden],[tabindex],audio,video,input')||
         Boolean(node141.querySelector('img,[hidden],[tabindex],audio,video,input'))))))sync141()
  })
  if(document.body)observer141.observe(document.body,
    {childList:true,subtree:true,attributes:true,attributeFilter:['hidden']})
}

// 第 142 輪：加入主畫面名稱、磚色、影片內嵌播放、
// 快捷鍵衝突與自動聚焦防跳動資訊正確化（只改
// main.ts，不新增按鈕）。原本手機把遊戲加入主畫面
// 時沒有專屬名稱，可能顯示一長串網頁標題；Windows
// 磚色沒有設定；影片元素在手機可能被強制全螢幕或
// 跳出子母畫面；accesskey 會和遊戲自己的快捷鍵打架；
// autofocus 會讓頁面載入時跳動、手機還會彈出鍵盤。
// 本輪補齊：application-name／
// apple-mobile-web-app-title「南海爭霸」；
// msapplication-TileColor 與 theme-color 一致；
// video playsinline＋disablepictureinpicture；移除
// accesskey 與 autofocus。第 139 輪把手修復（操作列
// 裡面 220px 金色橫條、整條上緣可拖）完全保留；
// 戰場選單（#pause）完全不動，⚔️ 線上對戰入口與
// 小地圖開關不變，不改平衡與同步格式；上游版沒有
// 這些元素時自動略過。
{
  const inPause142=(el:Element)=>Boolean(el.closest('#pause'))
  for(const [name142,content142] of[
    ['application-name','南海爭霸'],
    ['apple-mobile-web-app-title','南海爭霸'],
    ['msapplication-TileColor','#0a1224'],
  ]){
    if(document.querySelector(`meta[name="${name142}"]`))continue
    const meta142=document.createElement('meta')
    meta142.name=name142;meta142.content=content142
    document.head.appendChild(meta142)
  }
  const sync142=()=>{
    document.querySelectorAll<HTMLVideoElement>('video').forEach(video142=>{
      if(inPause142(video142))return
      video142.playsInline=true
      video142.disablePictureInPicture=true
    })
    document.querySelectorAll<HTMLElement>('[accesskey],[autofocus]').forEach(el142=>{
      if(inPause142(el142))return
      el142.removeAttribute('accesskey')
      el142.removeAttribute('autofocus')
    })
  }
  sync142()
  const observer142=new MutationObserver(mutations142=>{
    if(mutations142.some(mutation142=>Array.from(mutation142.addedNodes).some(node142=>node142 instanceof Element&&
      (node142.matches('video,[accesskey],[autofocus]')||
       Boolean(node142.querySelector('video,[accesskey],[autofocus]'))))))sync142()
  })
  if(document.body)observer142.observe(document.body,{childList:true,subtree:true})
}
