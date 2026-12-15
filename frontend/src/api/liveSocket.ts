export interface LiveFrameMessage {
  type: 'new_frame'
  path: string
  name: string
  index: number
  total: number
  mtime: number
}

export interface LiveSocketCallbacks {
  onNewFrame: (msg: LiveFrameMessage) => void
  onOpen: () => void
  onClose: () => void
}

export class LiveSocketClient {
  private ws: WebSocket | null = null
  private reconnectTimer: number | null = null
  private disposed = false
  private watchDir = ''
  private maxFps = 3
  private callbacks: LiveSocketCallbacks

  constructor(callbacks: LiveSocketCallbacks) {
    this.callbacks = callbacks
  }

  public connect(dir: string, maxFps: number): void {
    this.watchDir = dir
    this.maxFps = maxFps
    this.disposed = false
    this.openSocket()
  }

  public updateWatch(dir: string, maxFps: number): void {
    this.watchDir = dir
    this.maxFps = maxFps
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'watch', dir, max_fps: maxFps }))
    }
  }

  public close(): void {
    this.disposed = true
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.ws) {
      this.ws.close()
      this.ws = null
    }
  }

  private openSocket(): void {
    if (this.disposed) return
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url = `${proto}//${window.location.host}/ws/live`

    try {
      const ws = new WebSocket(url)
      this.ws = ws

      ws.onopen = () => {
        if (this.disposed) {
          ws.close()
          return
        }
        this.callbacks.onOpen()
        ws.send(
          JSON.stringify({
            action: 'watch',
            dir: this.watchDir,
            max_fps: this.maxFps,
          }),
        )
      }

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data)
          if (data.type === 'new_frame') {
            this.callbacks.onNewFrame(data as LiveFrameMessage)
          }
        } catch {
          // ignore malformed messages
        }
      }

      ws.onclose = () => {
        this.callbacks.onClose()
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2000)
        }
      }

      ws.onerror = () => {
        ws.close()
      }
    } catch {
      this.callbacks.onClose()
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2000)
      }
    }
  }
}
