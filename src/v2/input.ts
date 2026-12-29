export interface ScreenPoint { x: number; y: number }
export interface CameraTransform { x: number; y: number; zoom: number }
export interface PinchState { distance: number; midpoint: ScreenPoint }
export interface CameraMovementInput {
  keys: ReadonlySet<string>
  preset: 'ijkl' | 'qwsd'
  pointerOnWorld: boolean
  pointer: ScreenPoint
  width: number
  height: number
  edgeMargin?: number
}

export function screenPoint(clientX: number, clientY: number): ScreenPoint {
  return { x: clientX, y: clientY }
}

export function screenToWorldPoint(screen: ScreenPoint, camera: CameraTransform, visualOffset: ScreenPoint = { x: 0, y: 0 }): ScreenPoint {
  return {
    x: camera.x + (screen.x - visualOffset.x) / camera.zoom,
    y: camera.y + (screen.y - visualOffset.y) / camera.zoom,
  }
}

export function pinchState(first: ScreenPoint, second: ScreenPoint): PinchState {
  return {
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    midpoint: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 }
  }
}

export function pinchUpdate(previous: PinchState, next: PinchState) {
  return {
    zoomRatio: next.distance / previous.distance,
    pan: { x: next.midpoint.x - previous.midpoint.x, y: next.midpoint.y - previous.midpoint.y }
  }
}

export function touchExceededTapThreshold(start: ScreenPoint, current: ScreenPoint, threshold = 16): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > threshold
}

export function touchPanDelta(previous: ScreenPoint, current: ScreenPoint): ScreenPoint {
  return { x: previous.x - current.x, y: previous.y - current.y }
}

export function cameraMovementIntent(input: CameraMovementInput): ScreenPoint {
  const [up, down, left, right] = input.preset === 'ijkl'
    ? ['i', 'k', 'j', 'l']
    : ['w', 's', 'q', 'd']
  let x = 0, y = 0
  if (input.keys.has(up) || input.keys.has('arrowup')) y--
  if (input.keys.has(down) || input.keys.has('arrowdown')) y++
  if (input.keys.has(left) || input.keys.has('arrowleft')) x--
  if (input.keys.has(right) || input.keys.has('arrowright')) x++
  if (input.pointerOnWorld) {
    const margin = input.edgeMargin ?? 24
    const edgeX = input.pointer.x < margin
      ? -(margin - input.pointer.x) / margin
      : input.pointer.x > input.width - margin
        ? (input.pointer.x - (input.width - margin)) / margin
        : 0
    const edgeY = input.pointer.y < margin
      ? -(margin - input.pointer.y) / margin
      : input.pointer.y > input.height - margin
        ? (input.pointer.y - (input.height - margin)) / margin
        : 0
    x += edgeX
    y += edgeY
  }
  return { x, y }
}
