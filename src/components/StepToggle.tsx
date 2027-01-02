import type { StoryStep, Objective } from '../domain/types.ts'
import { useI18n } from '../i18n/index.tsx'
import { useProgress } from '../state/progress.tsx'

/** Ticks a story step away from its page: on a map, while preparing a raid. */
export function StepToggle({ step }: { step: Objective | StoryStep }) {
  const { t } = useI18n()
  const { story, setStory } = useProgress()
  return (
    <label className="done-toggle">
      <input type="checkbox" checked={story[step.id] === true} aria-label={t.story.markStep(step.text)}
        onChange={() => setStory([step.id], !story[step.id])} />
    </label>
  )
}
