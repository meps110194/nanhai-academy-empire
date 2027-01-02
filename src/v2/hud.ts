import type { NuclearEraStatus } from './nuclear-era-status.ts'

export interface ActionButtonProgress { percent: number; label: string }

export interface SelectionBarInput {
  healthPercent: number
  trainingPercent: number | null
  demolitionPercent: number | null
  b2CountdownPercent: number | null
}

export function selectionBarMarkup(input: SelectionBarInput): string {
  const training = input.trainingPercent === null ? '' : `<span class="train-track"><i style="width:${input.trainingPercent}%"></i></span>`
  const demolition = input.demolitionPercent === null ? '' : `<span class="demolish-track" role="progressbar" aria-label="拆除工作進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(input.demolitionPercent)}"><i style="width:${input.demolitionPercent}%"></i></span>`
  const nuclear = input.b2CountdownPercent === null ? '' : `<span class="train-track b2-mission-track" role="progressbar" aria-label="B-2 投彈倒數進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(input.b2CountdownPercent)}"><i style="width:${input.b2CountdownPercent}%"></i></span>`
  const health = Math.max(0, Math.min(100, input.healthPercent))
  const healthClass = health <= 25 ? ' health-low' : health <= 50 ? ' health-mid' : ''
  return `<span class="health-track${healthClass}"><i style="width:${health}%"></i></span>${training}${demolition}${nuclear}`
}

export function createActionButton(
  name: string,
  glyph: string,
  cost: string,
  locked: boolean,
  handler: () => void,
  progress: ActionButtonProgress | null = null,
  lockHint = '目前尚未解鎖或條件不足',
  onTouch?: () => void,
  afterClick?: () => void
): HTMLButtonElement {
  const button = document.createElement('button')
  button.className = 'command-button' + (locked ? ' locked' : '') + (progress ? ' working' : '')
  button.disabled = locked
  button.title = `${name}｜${progress?.label ?? cost}${locked ? '｜' + lockHint : ''}`
  button.setAttribute('aria-label', button.title)
  button.innerHTML = `<span class="command-visual">${glyph}</span><strong>${name}</strong><small>${progress?.label ?? cost}</small><span class="card-progress" role="progressbar" aria-label="${name}進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(progress?.percent ?? 0)}"><i style="width:${progress?.percent ?? 0}%"></i></span>`
  button.addEventListener('click', event => {
    if ((event as PointerEvent).pointerType === 'touch') onTouch?.()
    handler()
    afterClick?.()
  })
  return button
}

export function renderNuclearEraHud(
  statusElement: HTMLElement,
  openButton: HTMLButtonElement,
  status: NuclearEraStatus,
  details = status.details
) {
  statusElement.classList.remove('hidden')
  statusElement.textContent = status.label
  statusElement.title = details
  statusElement.dataset.nuclearState = status.state
  statusElement.setAttribute('aria-label', `${status.label}。${details}`)
  openButton.classList.toggle('hidden', status.state === 'disabled' || status.state === 'upgrading' || status.state === 'unlocked')
  openButton.textContent = status.state === 'ready' ? '前往核能升級' : '查看升級條件'
  openButton.setAttribute('aria-label', `${openButton.textContent}：${details}`)
}
