export function expectedPublicMatchAlliances(mode, capacity) {
  if (mode === 'ffa') return Array.from({ length: capacity }, (_, team) => team)
  if (mode === '2v2' && capacity === 4) return [0, 1, 1, 0]
  if (mode === '3v3' && capacity === 6) return [0, 0, 0, 1, 1, 1]
  if (mode === '4v4' && capacity === 8) return [0, 0, 0, 0, 1, 1, 1, 1]
  return null
}

export function validatePublicMatchOutcome(result, capacity, mode = 'ffa') {
  if (!result || typeof result !== 'object' || !Number.isInteger(capacity) || capacity < 2 || capacity > 8) {
    return { ok: false, message: '公開戰績資料不完整，未能保存' }
  }
  const expectedAlliances = expectedPublicMatchAlliances(mode, capacity)
  if (!expectedAlliances) return { ok: false, message: '公開戰績房型無效，未能保存' }

  if (typeof result.draw !== 'boolean') {
    return { ok: false, message: '公開戰績勝負狀態無效，未能保存' }
  }
  if (result.draw) {
    if (result.winnerTeam !== null) return { ok: false, message: '和局戰績不可指定勝方，未能保存' }
  } else if (!Number.isInteger(result.winnerTeam) || result.winnerTeam < 0 || result.winnerTeam >= capacity) {
    return { ok: false, message: '公開戰績勝方席位無效，未能保存' }
  }

  if (!Array.isArray(result.alliances) || result.alliances.length !== capacity || result.alliances.some(team => !Number.isInteger(team) || team < 0 || team >= capacity)) {
    return { ok: false, message: '公開戰績隊伍資料無效，未能保存' }
  }
  if (result.alliances.some((team, index) => team !== expectedAlliances[index])) {
    return { ok: false, message: '公開戰績隊伍與房間設定不符，未能保存' }
  }

  if (!Number.isFinite(result.durationSeconds) || result.durationSeconds < 0 || result.durationSeconds > 86400) {
    return { ok: false, message: '公開戰績時間資料無效，未能保存' }
  }

  return {
    ok: true,
    draw: result.draw,
    winnerTeam: result.draw ? null : result.winnerTeam,
    alliances: expectedAlliances,
    durationSeconds: Math.floor(result.durationSeconds)
  }
}
