/** The main renderer only positions and shows a private native view.
 * No terminal byte stream, input function or command string is exposed. */
export type DockBounds = { x: number; y: number; width: number; height: number; dark: boolean }
export type DockState = { lease: string; tabs: number; running: number; collapsed?: boolean }
export interface TerminalDock {
  status: (lease: string) => Promise<DockState>
  open: (lease: string) => Promise<boolean>
  place: (lease: string, bounds: DockBounds | null) => void
  listen: (update: (state: DockState) => void) => () => void
}
