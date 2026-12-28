export type NuclearEraState = 'disabled' | 'prerequisite' | 'blocked' | 'ready' | 'upgrading' | 'unlocked'

export interface NuclearEraStatusInput {
  enabled: boolean
  era: number
  pendingTarget: number | null
  pendingRemaining: number | null
  blocker: string
  eras: readonly string[]
  nextEraRequirement?: string
}

export interface NuclearEraStatus {
  state: NuclearEraState
  label: string
  details: string
}

/** Shared player-facing nuclear-era state for the HUD and era command panel. */
export function nuclearEraStatus(input: NuclearEraStatusInput): NuclearEraStatus {
  const { enabled, era, pendingTarget, pendingRemaining, blocker, eras, nextEraRequirement } = input
  if (!enabled) {
    return {
      state: 'disabled',
      label: '核能時代規則未開啟',
      details: '本局只開放前四個時代。若要進入核能時代，請返回主畫面重新開始，並在「多人／進階設定」開啟核能規則。'
    }
  }
  if (era >= 4) return { state: 'unlocked', label: '核能時代已解鎖', details: '已進入第五時代。' }
  if (pendingTarget === 4 && pendingRemaining !== null) {
    return {
      state: 'upgrading',
      label: `核能升級中 · ${Math.ceil(pendingRemaining)} 秒`,
      details: `升級完成後進入${eras[4]}。`
    }
  }
  if (era < 3) {
    return {
      state: 'prerequisite',
      label: '核能規則已開啟 · 先升至新能源時代',
      details: `第五時代已開放；請先逐級升至新能源時代，完成後才能開始核能升級。${nextEraRequirement ? `核能升級需 ${nextEraRequirement}。` : ''}`
    }
  }
  if (blocker) {
    return {
      state: 'blocked',
      label: `核能升級受阻 · ${blocker.includes('資源不足') ? '資源不足' : '條件未滿'}`,
      details: blocker
    }
  }
  return { state: 'ready', label: '核能規則已開啟 · 可升級至核能時代', details: '目前可開始第五時代升級。' }
}
