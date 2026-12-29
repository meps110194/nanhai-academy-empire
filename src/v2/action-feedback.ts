import { BUILDING_NAMES, TECHNOLOGIES, UNIT_NAMES, type BuildingType, type TechId, type UnitType } from './sim.ts'

export function actionLabel(action: Record<string, unknown>): string {
  if (action.kind === 'train') return UNIT_NAMES[action.unit as UnitType] ?? '部隊'
  if (action.kind === 'cancel-training') return '取消訓練'
  if (action.kind === 'advance') return '時代升級'
  if (action.kind === 'research') return TECHNOLOGIES[action.tech as TechId]?.name ?? '科技研發'
  if (action.kind === 'cancel-research') return '取消研究'
  if (action.kind === 'manufacture-nuclear-bomb') return '製造核彈'
  if (action.kind === 'cancel-nuclear-bomb') return '取消核彈製造'
  if (action.kind === 'cancel-b2-reload') return '取消 B-2 補彈'
  if (action.kind === 'build') return BUILDING_NAMES[action.building as BuildingType] ?? '建築'
  if (action.kind === 'cancel-construction') return '取消施工'
  if (action.kind === 'trade') return '市場交易'
  if (action.kind === 'shelter') return action.enter ? '進入防空洞' : '撤出避難人員'
  if (action.kind === 'command' && action.mode === 'demolish') return '拆除己方建築'
  if (action.kind === 'command' && action.mode === 'takeoff') return 'B-2 起飛'
  if (action.kind === 'command' && action.mode === 'nuclear-strike') return 'B-2 核打擊'
  if (action.kind === 'command') {
    if (action.mode === 'attack-move' || action.mode === 'behavior-attack') return '攻擊模式'
    if (action.mode === 'patrol') return '巡邏模式'
    if (action.mode === 'guard' || action.mode === 'behavior-defense') return '防禦模式'
    if (action.mode === 'rally') return '設定集合點'
    return '移動命令'
  }
  return '遊戲命令'
}

export function actionSuccessMessage(action: Record<string, unknown>): string {
  if (action.kind === 'train') return `${actionLabel(action)}已加入訓練佇列`
  if (action.kind === 'cancel-training') return '訓練已取消，未完成材料返還 75%；如為 B-2，預留核彈已返還'
  if (action.kind === 'advance') return '時代升級已開始，研究會繼續進行'
  if (action.kind === 'research') return `已開始研發：${actionLabel(action)}`
  if (action.kind === 'cancel-research') return '研究已取消，未完成材料返還 75%'
  if (action.kind === 'manufacture-nuclear-bomb') return '核彈製造已開始'
  if (action.kind === 'cancel-nuclear-bomb') return '核彈製造已取消，未完成材料返還 75%'
  if (action.kind === 'cancel-b2-reload') return 'B-2 補彈已取消，預留核彈返還庫存'
  if (action.kind === 'build') return `已開始建造：${actionLabel(action)}`
  if (action.kind === 'cancel-construction') return '已取消施工，未施工材料已返還'
  if (action.kind === 'trade') return '市場交易已完成'
  if (action.kind === 'shelter') return action.enter ? '人員已進入防空洞' : '人員已撤出防空洞'
  if (action.kind === 'command') return `已下達：${actionLabel(action)}`
  if (action.kind === 'surrender') return '投降命令已接受'
  return `${actionLabel(action)}命令已接受`
}
