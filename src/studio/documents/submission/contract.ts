import type { StudioLocator } from '../../contract'
import type { Paper } from '../../model'

export interface SubmissionProps {
  title: string
  paper: Paper
  close: () => void
  locate?: (location: StudioLocator) => void
}
