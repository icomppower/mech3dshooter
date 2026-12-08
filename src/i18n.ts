// Languages. The English text is the key, so call sites stay readable:
//   t('WAVE {n}', { n: 3 })
// Static markup opts in with a bare `data-i18n` attribute; its English content
// is remembered on first pass and re-rendered whenever the language changes.

export type Lang = 'en' | 'zh' | 'ja';

export const LANGS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'zh', label: '繁體中文' },
  { id: 'ja', label: '日本語' },
];

type Entry = [zh: string, ja: string];

const DICT: Record<string, Entry> = {
  // ---- title / menus ----
  'MOBILE ARMOR HUNT': ['機動裝甲獵殺', 'モビルアーマー討伐'],
  SORTIE: ['出擊', '出撃'],
  CONTROLS: ['按鍵設定', 'キー設定'],
  LANGUAGE: ['語言', '言語'],
  'HANGAR BRIEFING': ['機庫簡報', 'ハンガー・ブリーフィング'],
  EASY: ['簡單', 'イージー'],
  NORMAL: ['普通', 'ノーマル'],
  HARD: ['困難', 'ハード'],
  LAUNCH: ['發進', '発進'],
  'TRAINING (WAVES)': ['訓練（波次）', 'トレーニング（ウェーブ）'],
  LOADOUT: ['武裝配置', '装備'],
  BACK: ['返回', '戻る'],
  'FIELD UPGRADE': ['戰地強化', 'フィールド強化'],
  'Select one enhancement': ['選擇一項強化', '強化を一つ選択'],
  PAUSED: ['暫停', 'ポーズ'],
  RESUME: ['繼續', '再開'],
  'QUIT TO HANGAR': ['返回機庫', 'ハンガーへ戻る'],
  'SETTINGS · QUALITY': ['設定 · 畫質', '設定 · 画質'],
  AUTO: ['自動', '自動'],
  LOWEST: ['最低', '最低'],
  LOW: ['低', '低'],
  MEDIUM: ['中', '中'],
  HIGH: ['高', '高'],
  'LOADOUT & CONTROLS': ['武裝與按鍵', '装備とキー設定'],
  'Pick two slots to swap their specials.': ['點選兩個欄位以交換特殊武器。', 'スロットを二つ選ぶと特殊武器を入れ替えます。'],
  ' Click a control, then press a key or mouse button.': ['點選操作項目，再按下鍵盤或滑鼠按鍵即可更改。', '項目をクリックしてから、キーかマウスボタンを押すと変更できます。'],
  'RESET TO DEFAULTS': ['恢復預設', '初期設定に戻す'],
  DONE: ['完成', '完了'],
  'TARGET DESTROYED': ['目標已擊毀', '目標撃破'],
  HANGAR: ['機庫', 'ハンガー'],
  RETRY: ['重試', 'リトライ'],
  'UNIT DESTROYED': ['機體被擊毀', '機体大破'],
  'PLAY AGAIN': ['再玩一次', 'もう一度'],
  'MISSION COMPLETE': ['任務完成', 'ミッション完了'],
  OVERHEAT: ['過熱', 'オーバーヒート'],
  WARNING: ['警告', '警告'],
  'CLICK SCREEN TO AIM & SHOOT': ['點擊畫面以瞄準射擊', '画面をクリックして照準・射撃'],
  'Destruction off: this browser has no WebGPU': ['破壞效果關閉：此瀏覽器不支援 WebGPU', '破壊表現オフ：このブラウザは WebGPU 非対応です'],
  'Touch controls on. Plays best in landscape.': ['已啟用觸控操作，建議橫向遊玩。', 'タッチ操作オン。横向きでのプレイがおすすめ。'],
  'PRESS…': ['請按鍵…', 'キーを押す…'],

  // ---- hangar ----
  'The Walking Fortress': ['行走要塞', '歩く要塞'],
  'Four-legged siege armor. Ruined desert base, dusk.': ['四足攻城裝甲。沙漠廢棄基地，黃昏。', '四脚の攻城アーマー。砂漠の廃基地、夕暮れ。'],
  CLASSIFIED: ['機密', '機密'],
  'Orbital contact. Data sealed.': ['軌道目標。資料封存。', '軌道上の目標。データ封印中。'],
  'Ground contact. Data sealed.': ['地面目標。資料封存。', '地上の目標。データ封印中。'],
  'as designed': ['原始設計', '設計どおり'],
  'boss dmg {a} · yours {b}': ['首領傷害 {a} · 我方傷害 {b}', 'ボス火力 {a} · 自機火力 {b}'],
  'best {t}': ['最佳 {t}', 'ベスト {t}'],
  'BEST TIME ({d}): {t}': ['最佳時間（{d}）：{t}', 'ベストタイム（{d}）：{t}'],

  // ---- result ----
  '{name} DESTROYED': ['{name} 已擊毀', '{name} 撃破'],
  DIFFICULTY: ['難度', '難易度'],
  TIME: ['時間', 'タイム'],
  'DAMAGE TAKEN': ['承受傷害', '被ダメージ'],
  'DAMAGE DEALT': ['造成傷害', '与ダメージ'],
  'BEST TIME': ['最佳時間', 'ベストタイム'],
  'NEW BEST': ['新紀錄', '新記録'],
  '{name} at {pct}% — phase {phase}': ['{name} 剩餘 {pct}% — 第 {phase} 階段', '{name} 残り {pct}% — フェーズ {phase}'],
  'Wave {wave} — {kills} enemies destroyed': ['第 {wave} 波 — 擊毀 {kills} 架敵機', 'ウェーブ {wave} — 撃破 {kills} 機'],
  'SCORE: {total}  ({kills} kills x 100 + time bonus {bonus} — {time}s)': [
    '得分：{total}（擊墜 {kills} x 100 + 時間獎勵 {bonus} — {time} 秒）',
    'スコア：{total}（撃破 {kills} x 100 + タイムボーナス {bonus} — {time} 秒）',
  ],

  // ---- quality ----
  Lowest: ['最低', '最低'],
  Low: ['低', '低'],
  Medium: ['中', '中'],
  High: ['高', '高'],
  'Quality: {tier}{suffix} — change in Settings (ESC)': ['畫質：{tier}{suffix} — 可在設定中更改（ESC）', '画質：{tier}{suffix} — 設定で変更（ESC）'],
  ' (measuring…)': ['（測量中…）', '（計測中…）'],
  ' (auto)': ['（自動）', '（自動）'],
  'Quality: {tier}': ['畫質：{tier}', '画質：{tier}'],

  // ---- controls ----
  'Move forward': ['前進', '前進'],
  'Move back': ['後退', '後退'],
  'Strafe left': ['向左平移', '左へ平行移動'],
  'Strafe right': ['向右平移', '右へ平行移動'],
  'Boost walk (hold)': ['推進衝刺（按住）', 'ブースト移動（長押し）'],
  'Quick dash / hold: boost-jump': ['快速閃避／按住：推進跳躍', 'クイックダッシュ／長押し：ブーストジャンプ'],
  'Beam rifle': ['光束步槍', 'ビームライフル'],
  'Beam saber': ['光束軍刀', 'ビームサーベル'],
  Bazooka: ['火箭筒', 'バズーカ'],
  'Special slot {n}': ['特殊武器欄 {n}', '特殊武器スロット {n}'],
  'Lock-on / next weak point': ['鎖定／切換弱點', 'ロックオン／次の弱点'],
  'Vent heat': ['排熱', '排熱'],
  Loadout: ['武裝配置', '装備'],
  Move: ['移動', '移動'],
  Specials: ['特殊武器', '特殊武器'],
  'Beam saber (3-hit combo)': ['光束軍刀（三連擊）', 'ビームサーベル（3連撃）'],
  'Boost walk': ['推進衝刺', 'ブースト移動'],
  'Quick dash · hold: boost-jump': ['快速閃避 · 按住：推進跳躍', 'クイックダッシュ · 長押し：ブーストジャンプ'],
  'Lock-on': ['鎖定', 'ロックオン'],
  'LEFT THUMB': ['左手拇指', '左親指'],
  'RIGHT THUMB': ['右手拇指', '右親指'],
  'TOP SLOTS': ['上方欄位', '上のスロット'],
  'Move · drag far to boost': ['移動 · 拖遠即推進衝刺', '移動 · 大きく倒すとブースト'],
  'Drag to look': ['拖曳轉動視角', 'ドラッグで視点操作'],
  'Beam rifle (hold)': ['光束步槍（按住）', 'ビームライフル（長押し）'],
  'Beam saber · bazooka': ['光束軍刀 · 火箭筒', 'ビームサーベル · バズーカ'],
  'Next weak point (auto-locks)': ['切換弱點（自動鎖定）', '次の弱点（自動ロック）'],
  'Specials · hold MEGA to charge': ['特殊武器 · 按住 MEGA 蓄力', '特殊武器 · MEGA は長押しでチャージ'],
  FIRE: ['射擊', '射撃'],
  DASH: ['閃避', 'ダッシュ'],
  SABER: ['軍刀', 'サーベル'],
  BZK: ['火箭', 'バズ'],
  LOCK: ['鎖定', 'ロック'],
  VENT: ['排熱', '排熱'],

  // ---- specials ----
  'Missile pod': ['飛彈莢艙', 'ミサイルポッド'],
  'Remote drones': ['遙控浮游砲', 'リモートドローン'],
  'Charged mega-beam': ['蓄力巨型光束', 'チャージ・メガビーム'],
  'Shield deflect': ['護盾反射', 'シールド反射'],
  'Overload burst': ['超載爆發', 'オーバーロード'],
  '8 homing missiles': ['8 枚追蹤飛彈', '誘導ミサイル 8 発'],
  '4 drones orbit and fire for 8 s': ['4 架浮游砲環繞射擊 8 秒', 'ドローン 4 機が 8 秒間周回射撃'],
  'Hold 1.5 s, huge damage, heat +70': ['按住 1.5 秒，超高傷害，熱量 +70', '1.5 秒長押し、大ダメージ、熱 +70'],
  'Timed block; perfect timing reflects beams': ['抓準時機格擋；完美時機可反射光束', 'タイミング防御。完璧なら光線を反射'],
  '10 s of no heat and faster boost': ['10 秒內不生熱且推進更快', '10 秒間発熱なし、ブースト強化'],

  // ---- upgrades ----
  'Hyper Beam Rifle': ['高出力光束步槍', 'ハイパービームライフル'],
  '+50% beam rifle damage': ['光束步槍傷害 +50%', 'ビームライフル威力 +50%'],
  'Magnetic Coating': ['磁力塗層', 'マグネットコーティング'],
  '+25% movement speed': ['移動速度 +25%', '移動速度 +25%'],
  'Composite Armor': ['複合裝甲', '複合装甲'],
  '+40% max HP, fully restored': ['最大耐久 +40%，並完全修復', '最大耐久 +40%、全回復'],
  'Reactor Booster': ['反應爐增壓器', 'リアクターブースター'],
  '+40% boost gauge': ['推進槽 +40%', 'ブーストゲージ +40%'],
  'Full Burst Mode': ['全彈連射模式', 'フルバーストモード'],
  'Beam rifle fires a 3-shot burst': ['光束步槍改為三連發', 'ビームライフルが 3 点バーストに'],
  'Deep Sensor Suite': ['深層感測套件', 'ディープセンサー'],
  '+50% lock-on range, improved tracking': ['鎖定距離 +50%，追蹤性能提升', 'ロック距離 +50%、追尾性能向上'],

  // ---- combat HUD ----
  VENTING: ['排熱中', '排熱中'],
  'WEAPONS LOCKED': ['武器鎖死', '武器ロック'],
  'CHARGING {pct}%': ['蓄力 {pct}%', 'チャージ {pct}%'],
  'OVERLOAD {t}': ['超載 {t}', 'オーバーロード {t}'],
  OVERLOAD: ['超載', 'オーバーロード'],
  DEFLECT: ['反射', '反射'],
  GUARD: ['防禦', 'ガード'],
  'WAVE {a}/{b}': ['第 {a}/{b} 波', 'ウェーブ {a}/{b}'],
  'ENEMIES: {n}': ['敵機：{n}', '敵機：{n}'],
  'WAVE {n}': ['第 {n} 波', 'ウェーブ {n}'],
  'WAVE CLEARED': ['波次肅清', 'ウェーブクリア'],
  'WARNING: {name} APPROACHING': ['警告：{name} 接近中', '警告：{name} 接近'],
  'WARNING: ACE DETECTED': ['警告：偵測到王牌機', '警告：エース機を確認'],
  'Show me what that machine can do!': ['讓我看看那台機體的能耐！', 'その機体の力、見せてもらおう！'],
  'NO EFFECT': ['無效', '効果なし'],
  'PERFECT DEFLECT': ['完美反射', 'パーフェクト反射'],

  // ---- TYPHON ----
  'CORE — EXPOSED': ['核心 — 外露', 'コア — 露出'],
  'CORE — SHELLED': ['核心 — 裝甲覆蓋', 'コア — 装甲内'],
  'TURRET {n}': ['砲塔 {n}', '砲塔 {n}'],
  'KNEE PLATE {n}': ['膝部裝甲 {n}', '膝装甲 {n}'],
  'BARRIER GENERATOR {n}': ['屏障產生器 {n}', 'バリア発生器 {n}'],
  HULL: ['機身', '船体'],
  "It's down! Hit the core!": ['它倒下了！攻擊核心！', '倒れた！コアを叩け！'],
  'Barrier down! Beam weapons are live!': ['屏障解除！光束武器有效！', 'バリア消失！ビーム兵器が通る！'],
  'BARRIER DETECTED': ['偵測到屏障', 'バリア検知'],
  'Barrier detected, beam weapons ineffective!': ['偵測到屏障，光束武器無效！', 'バリアを検知、ビーム兵器は無効！'],
  'CORE EXPOSED': ['核心外露', 'コア露出'],
  'Core exposed! Everything you have!': ['核心外露！全力攻擊！', 'コア露出！全火力を叩き込め！'],
  'CHARGED SHOT — TAKE COVER': ['蓄力砲擊 — 尋找掩體', 'チャージ砲 — 遮蔽物へ'],
  'Vents are open — the core is exposed!': ['散熱口打開了 — 核心外露！', '排熱口が開いた — コアが露出！'],
  'PHASE 1 — SIEGE': ['第一階段 — 攻城', 'フェーズ 1 — 攻城'],
  'KNOCKED DOWN — CORE EXPOSED': ['擊倒 — 核心外露', 'ダウン — コア露出'],
  'MEGA-BEAM SWEEP': ['巨型光束掃射', 'メガビーム掃射'],
  'CHARGING — TAKE COVER OR DEFLECT': ['蓄力中 — 尋找掩體或反射', 'チャージ中 — 遮蔽か反射を'],
  'PHASE 2 — BARRIER UP: BEAMS INEFFECTIVE': ['第二階段 — 屏障啟動：光束無效', 'フェーズ 2 — バリア展開：ビーム無効'],
  'PHASE 2 — BARRIER DOWN': ['第二階段 — 屏障解除', 'フェーズ 2 — バリア消失'],
  'PHASE 3 — CORE EXPOSED': ['第三階段 — 核心外露', 'フェーズ 3 — コア露出'],
  'The ruins took it!': ['廢墟擋下來了！', '廃墟が受け止めた！'],
  // ---- new bosses ----
  'The Halo': ['光環', 'ヘイロー'],
  'Flying ring gunship. Break its wings to bring it down.': ['飛行環形砲艇。打斷翼刃把它拉下來。', '空飛ぶ環状ガンシップ。翼を折って落とせ。'],
  'The Sand Wyrm': ['沙蟲', 'サンドワーム'],
  'Burrowing machine. Watch the ground under your feet.': ['鑽地機械。留意腳下的地面。', '地中を掘り進む機械。足元に注意。'],
  'The Rival': ['宿敵', 'ライバル'],
  'A black suit on your own frame. Deflect its lunge.': ['與你同型的黑色機體。彈反它的突刺。', '同じフレームの黒い機体。突進を弾き返せ。'],
  'WING {n}': ['翼刃 {n}', 'ウィング {n}'],
  'CORE — HALO FIELD': ['核心 — 光環力場', 'コア — ヘイロー力場'],
  'GROUNDED — CORE EXPOSED': ['墜地 — 核心外露', '墜落 — コア露出'],
  'STUNNED — CORE EXPOSED': ['癱瘓 — 核心外露', 'スタン — コア露出'],
  'WHEEL OF BLADES — JUMP THE SPOKES': ['刃輪 — 跳過光束', 'ブレードホイール — 光条を跳べ'],
  'WHEEL OF BLADES': ['刃輪', 'ブレードホイール'],
  'FALLING STAR — GET CLEAR': ['墜星 — 快離開', 'フォーリングスター — 退避'],
  'PHASE 1 — VIGIL': ['第一階段 — 監視', 'フェーズ1 — 監視'],
  'PHASE 2 — WHEEL': ['第二階段 — 刃輪', 'フェーズ2 — ホイール'],
  'PHASE 3 — FALLING STAR': ['第三階段 — 墜星', 'フェーズ3 — フォーリングスター'],
  "It's falling! Hit the core!": ['它掉下來了！攻擊核心！', '落ちるぞ！コアを狙え！'],
  'HALO DESCENDING': ['光環下降', 'ヘイロー降下'],
  'It is coming down — watch the blades!': ['它降下來了 — 小心刀刃！', '降りてくる — ブレードに注意！'],
  'SERAPH ENRAGED': ['SERAPH 暴怒', 'SERAPH 激昂'],
  'It is going to ram us! Keep moving!': ['它要撞過來了！別停下！', '突っ込んでくる！止まるな！'],
  'It is stuck — hit the core!': ['它卡住了 — 攻擊核心！', '動けない — コアを撃て！'],
  MAW: ['巨口', '大顎'],
  'TAIL REACTOR': ['尾部反應爐', '尾部リアクター'],
  'ARMOR SEGMENT': ['裝甲節', '装甲セグメント'],
  'STUNNED — TAIL REACTOR EXPOSED': ['癱瘓 — 尾部反應爐外露', 'スタン — 尾部リアクター露出'],
  'SURFACED — TAIL REACTOR EXPOSED': ['浮出地面 — 尾部反應爐外露', '地上 — 尾部リアクター露出'],
  'BREACHING — MOVE': ['破土 — 快閃開', '突き上げ — 回避'],
  'PHASE 1 — HUNT': ['第一階段 — 獵殺', 'フェーズ1 — 狩り'],
  'PHASE 2 — BARRAGE': ['第二階段 — 砲擊', 'フェーズ2 — 砲撃'],
  'PHASE 3 — FRENZY': ['第三階段 — 狂暴', 'フェーズ3 — 狂乱'],
  'Its jaw is gone — the reactor is open!': ['它的下顎毀了 — 反應爐外露！', '顎が砕けた — リアクターが開いた！'],
  'SEISMIC SURGE': ['地震波動', '地殻振動'],
  'It is surfacing — incoming mortars!': ['它浮上來了 — 迫擊砲來襲！', '浮上する — 迫撃弾が来る！'],
  'LEVIATHAN FRENZY': ['LEVIATHAN 狂暴', 'LEVIATHAN 狂乱'],
  'It will not stop — stay off the ground when it lands!': ['它停不下來 — 它落地時別站在地上！', '止まらない — 着地の瞬間は地面を離れろ！'],
  ECLIPSE: ['ECLIPSE', 'ECLIPSE'],
  'ECLIPSE — STAGGERED': ['ECLIPSE — 失衡', 'ECLIPSE — よろめき'],
  'STAGGERED — STRIKE NOW': ['失衡 — 立刻攻擊', 'よろめき — 今だ'],
  'SABER LUNGE — DEFLECT OR DASH': ['光劍突刺 — 彈反或衝刺', 'サーベル突進 — 弾くかダッシュ'],
  'CRESCENT WAVES': ['月牙斬波', '三日月波'],
  'PHASE 1 — DUEL': ['第一階段 — 決鬥', 'フェーズ1 — 決闘'],
  'PHASE 2 — SHADOW': ['第二階段 — 暗影', 'フェーズ2 — 影'],
  'PHASE 3 — MIRROR': ['第三階段 — 鏡像', 'フェーズ3 — 鏡'],
  'A decoy!': ['是分身！', '分身だ！'],
  'BEHIND YOU': ['在你後面', '後ろだ'],
  'ECLIPSE: LIMITER OFF': ['ECLIPSE：限制器解除', 'ECLIPSE：リミッター解除'],
  '"You can keep up. Good."': ['「你跟得上。很好。」', '「ついて来られるか。いいだろう。」'],
  'MIRROR SYSTEM ACTIVE': ['鏡像系統啟動', 'ミラーシステム起動'],
  '"Which one of me do you shoot?"': ['「你要打哪一個我？」', '「どの俺を撃つ？」'],
  // ---- suits ----
  'All-rounder': ['全能型', '万能型'],
  'Balanced frame. Three dashes, steady rifle.': ['均衡機體。三次衝刺，步槍穩定。', 'バランス型。ダッシュ3回、安定したライフル。'],
  'Siege frame': ['攻城型', '攻城型'],
  'Heavy armor and twin shoulder cannons. Slow, two dashes, huge bazooka.': ['重裝甲加雙肩砲。速度慢，兩次衝刺，火箭砲威力巨大。', '重装甲と双肩キャノン。鈍足、ダッシュ2回、強力なバズーカ。'],
  Interceptor: ['攔截型', '迎撃型'],
  'Paper armor, four fast dashes, a saber that bites. Do not get hit.': ['紙裝甲，四次快速衝刺，光劍兇猛。別被打中。', '紙装甲、高速ダッシュ4回、鋭いサーベル。被弾するな。'],
  // ---- campaign ----
  CAMPAIGN: ['戰役', 'キャンペーン'],
  'CONTINUE CAMPAIGN · STAGE {n}': ['繼續戰役 · 第 {n} 關', 'キャンペーン再開 · ステージ {n}'],
  'NEW CAMPAIGN': ['重新開始戰役', 'キャンペーンを最初から'],
  'STAGE {n}: {name}': ['第 {n} 關：{name}', 'ステージ {n}：{name}'],
  'DUNE OUTSKIRTS': ['沙丘外圍', '砂丘の外縁'],
  'BROKEN SKYLINE': ['殘破天際', '崩れた空'],
  'BLACK SUN': ['黑日', '黒い太陽'],
  'FORTRESS GATE': ['要塞之門', '要塞の門'],
  'REPAIR KIT +{n}': ['修理包 +{n}', 'リペアキット +{n}'],
  'ARMOR PLATE Lv {n}': ['裝甲板 Lv {n}', '装甲板 Lv {n}'],
  'RIFLE CORE Lv {n}': ['步槍核心 Lv {n}', 'ライフルコア Lv {n}'],
  'CANNON CORE Lv {n}': ['火砲核心 Lv {n}', 'キャノンコア Lv {n}'],
  'SABER CORE Lv {n}': ['光劍核心 Lv {n}', 'サーベルコア Lv {n}'],
  'BURST FIRE UNLOCKED': ['解鎖三連射', '三点バースト解放'],
  'ENERGY CELL': ['能量電池', 'エネルギーセル'],
  'FURY: DAMAGE x2': ['狂怒：傷害 x2', 'フューリー：ダメージ x2'],
  '{n} K.O.!': ['擊破 {n}！', '{n} 機撃破！'],
  'OUTPOST TAKEN {a}/{b}': ['據點已佔領 {a}/{b}', '拠点制圧 {a}/{b}'],
  'AREA SECURED': ['區域已壓制', 'エリア制圧'],
  'ENEMY CAPTAIN ON THE FIELD': ['敵方隊長出現', '敵隊長が出現'],
  CAPTAIN: ['隊長', '隊長'],
  'SUPPLY DROP': ['補給空投', '補給投下'],
  'OUTPOSTS {a}/{b}': ['據點 {a}/{b}', '拠点 {a}/{b}'],
  'K.O.': ['擊破', '撃破'],
  ARMOR: ['裝甲', '装甲'],
  RIFLE: ['步槍', 'ライフル'],
  CANNON: ['火砲', 'キャノン'],
  FURY: ['狂怒', 'フューリー'],
  'STAGE {n} CLEARED': ['第 {n} 關完成', 'ステージ {n} クリア'],
  'NEXT: STAGE {n} — {name}': ['下一關：第 {n} 關 — {name}', '次へ：ステージ {n} — {name}'],
  'CAMPAIGN COMPLETE — {kills} K.O. in {time}': ['戰役完成 — 擊破 {kills}，用時 {time}', 'キャンペーン完了 — {kills} 機撃破、タイム {time}'],
  'Stage {n} — {kills} K.O.': ['第 {n} 關 — 擊破 {kills}', 'ステージ {n} — {kills} 機撃破'],
};

const STORAGE_KEY = 'gundam-arena.lang';
const INDEX: Record<Lang, number> = { en: -1, zh: 0, ja: 1 };

function detect(): Lang {
  const forced = new URLSearchParams(location.search).get('lang');
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage unavailable
  }
  for (const v of [forced, stored]) if (v === 'en' || v === 'zh' || v === 'ja') return v;
  const nav = (navigator.language || 'en').toLowerCase();
  if (nav.startsWith('zh')) return 'zh';
  if (nav.startsWith('ja')) return 'ja';
  return 'en';
}

let current: Lang = detect();
const listeners: (() => void)[] = [];

export function lang(): Lang {
  return current;
}

/** Translate an English string; `{name}` placeholders are filled from `params`. */
export function t(text: string, params?: Record<string, string | number>): string {
  const i = INDEX[current];
  let out = i < 0 ? text : (DICT[text]?.[i] ?? text);
  if (params) for (const k in params) out = out.split(`{${k}}`).join(String(params[k]));
  return out;
}

/** Re-render every `data-i18n` element (their English text is kept on the element). */
export function applyStatic(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((e) => {
    if (!e.dataset.i18n) e.dataset.i18n = e.textContent ?? '';
    e.textContent = t(e.dataset.i18n);
  });
  document.documentElement.lang = current === 'zh' ? 'zh-Hant' : current;
  document.body.dataset.lang = current;
}

export function setLang(next: Lang): void {
  if (next === current) return;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignore
  }
  applyStatic();
  for (const fn of listeners) fn();
}

export function onLangChange(fn: () => void): void {
  listeners.push(fn);
}
