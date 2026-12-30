import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseHandoffSuccessor, handoffCandidateTimedOut, handoffGuestsMatchRoster, nextHandoffSuccessor, nextLeaderEpoch, validateHandoffMatchRecordConsent, validateHandoffRoster, validateHostHandoffOffer } from '../src/v2/host-handoff.ts'

test('P2P 房主接手候選依席位排序，忽略離線、AI 與現任房主', () => {
  const seats = [
    { team: 4, peerId: 'p4', connected: true, human: true },
    { team: 1, peerId: 'p1', connected: false, human: true },
    { team: 2, peerId: 'p2', connected: true, human: false },
    { team: 3, peerId: 'p3', connected: true, human: true }
  ]
  assert.equal(chooseHandoffSuccessor(seats, 0)?.peerId, 'p3')
  assert.equal(chooseHandoffSuccessor(seats, 3)?.peerId, 'p4')
  assert.equal(chooseHandoffSuccessor([{ team: 1, peerId: 'p1', connected: false, human: true }], 0), null)
  assert.equal(chooseHandoffSuccessor([...seats, seats[0]], 0), null)
  assert.equal(nextHandoffSuccessor(seats,0,'p3')?.peerId,'p4','未確認候選失敗後應輪到下一位連線真人')
  assert.equal(nextHandoffSuccessor(seats,0,'p4')?.peerId,'p3','候選輪替應循環且不會卡在最後席')
  assert.equal(nextHandoffSuccessor(seats,0,'p1')?.peerId,'p3','已離線的舊候選不應阻止選出有效候選')
  assert.equal(handoffCandidateTimedOut(1000,3499),false,'候選確認期限尚未到時不可提早輪替')
  assert.equal(handoffCandidateTimedOut(1000,3500),true,'未送達或未確認滿 2.5 秒時必須輪替')
  assert.equal(handoffCandidateTimedOut(1000,999),false,'時鐘回退不能使候選逾時')
})

test('房主接手名單完整且 peer ID 必須對應唯一席位', () => {
  const factions = ['jianguo', 'guoyu', 'shiyou']
  const roster = [
    { team: 1, peerId: 'p1', faction: 'jianguo', nickname: '玩家一' },
    { team: 2, peerId: 'p2', faction: 'guoyu', nickname: '玩家二' }
  ]
  assert.deepEqual(validateHandoffRoster(roster, 3, factions), roster)
  assert.equal(validateHandoffRoster([...roster, { ...roster[1], team: 1 }], 3, factions), null)
  assert.equal(validateHandoffRoster([{ ...roster[0], peerId: 'p2' }, roster[1]], 3, factions), null)
  assert.equal(validateHandoffRoster([roster[0], { ...roster[1], faction: 'unknown' }], 3, factions), null)
  assert.equal(validateHandoffRoster([roster[0], null], 3, factions), null)
  assert.equal(validateHandoffRoster([roster[0], { ...roster[1], nickname: '一二三四五六七八九十一二三四五六七八' }], 3, factions), null)
})

test('房主接手 roster 必須精確對應 signalling 的存活訪客', () => {
  const roster = [
    { team: 1, peerId: 'p1', faction: 'jianguo', nickname: '玩家一' },
    { team: 2, peerId: 'p2', faction: 'guoyu', nickname: '玩家二' },
    { team: 3, peerId: 'p3', faction: 'shiyou', nickname: '玩家三' }
  ]
  assert.equal(handoffGuestsMatchRoster(roster, 'p2', ['p1', 'p3']), true)
  assert.equal(handoffGuestsMatchRoster(roster, 'p2', ['p1']), false)
  assert.equal(handoffGuestsMatchRoster(roster, 'p2', ['p1', 'p3', 'p4']), false)
  assert.equal(handoffGuestsMatchRoster(roster, 'p2', ['p1', 'p1']), false)
})

test('房主接手的公開戰績同意資料拒絕錯席與重複席位', () => {
  const consent = { hostTeam: 0, host: true, guests: [[1, true], [2, false]] }
  assert.deepEqual(validateHandoffMatchRecordConsent(consent, 3), { ok: true, consent })
  assert.deepEqual(validateHandoffMatchRecordConsent(null, 3), { ok: true, consent: null })
  assert.equal(validateHandoffMatchRecordConsent({ ...consent, guests: [[1, true], [1, false]] }, 3).ok, false)
  assert.equal(validateHandoffMatchRecordConsent({ ...consent, guests: [[0, true]] }, 3).ok, false)
  assert.equal(validateHandoffMatchRecordConsent({ ...consent, guests: [[3, true]] }, 3).ok, false)
})

test('接手 epoch 單調增加，快照 offer 綁定席位、回合與 tick', () => {
  assert.equal(nextLeaderEpoch(0), 1)
  assert.equal(nextLeaderEpoch(Number.MAX_SAFE_INTEGER), null)
  const offer = {
    version: 1,
    previousHostTeam: 0,
    nextHostTeam: 2,
    leaderEpoch: 8,
    roundId: 3,
    tick: 240,
    checkpoint: { version: 9, hash: 'a'.repeat(64), state: { tick: 240 } }
  }
  assert.equal(validateHostHandoffOffer(offer, { hostTeam: 0, leaderEpoch: 7, roundId: 3, tick: 200 }, 2), true)
  assert.equal(validateHostHandoffOffer({ ...offer, roundId: 2 }, { hostTeam: 0, leaderEpoch: 7, roundId: 3, tick: 200 }, 2), false)
  assert.equal(validateHostHandoffOffer({ ...offer, tick: 199 }, { hostTeam: 0, leaderEpoch: 7, roundId: 3, tick: 200 }, 2), false)
})
