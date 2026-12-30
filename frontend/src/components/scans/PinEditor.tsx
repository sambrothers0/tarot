import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LAYER_STYLES } from '../worldmap/layers'
import type { PinNote } from '../worldmap/types'

type Props = {
  pin: PinNote
  onSave: (pin: PinNote) => Promise<void>
  onClose: () => void
}

// In step with LAYER_STYLES, whose palette was checked for telling pins apart.
const COLOUR_NAMES = ['Orange', 'Cyan', 'Pink', 'Lime', 'Blue', 'Amber']

// The form under a kept scan's map for the pin last clicked. Saving it blank
// removes the note. Remounted per pin (`key`), so the draft starts from it.
export function PinEditor({ pin, onSave, onClose }: Props) {
  const [draft, setDraft] = useState(pin)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave({ ...draft, title: draft.title.trim(), note: draft.note.trim() })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this pin.')
      setSaving(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    // Close the form, not the open map behind it.
    event.stopPropagation()
    onClose()
  }

  const field =
    'rounded-lg border border-white/35 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-400'

  return (
    <form
      aria-label={`Pin at X ${pin.x}, Z ${pin.z}`}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
      className="mt-3 grid gap-3 rounded-2xl border border-violet-300/20 bg-white/5 p-4 text-left"
    >
      <p className="font-mono text-xs tabular-nums text-violet-100">
        X: {pin.x}, Z: {pin.z}
      </p>
      <input
        value={draft.title}
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        maxLength={60}
        placeholder="Title"
        aria-label="Pin title"
        className={field}
      />
      <textarea
        value={draft.note}
        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        maxLength={300}
        rows={2}
        placeholder="Description"
        aria-label="Pin description"
        className={field}
      />
      <fieldset className="flex flex-wrap items-center gap-2">
        <legend className="sr-only">Pin colour</legend>
        {[null, ...LAYER_STYLES.keys()].map((colour) => (
          <label
            key={colour ?? 'none'}
            title={colour == null ? 'Default' : COLOUR_NAMES[colour]}
            className="cursor-pointer rounded-full border-2 border-transparent p-0.5 has-[:checked]:border-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-violet-300"
          >
            <input
              type="radio"
              name="pin-colour"
              className="sr-only"
              checked={draft.color === colour}
              onChange={() => setDraft({ ...draft, color: colour })}
              aria-label={colour == null ? 'Default' : COLOUR_NAMES[colour]}
            />
            <span
              className="block h-5 w-5 rounded-full border border-white/40"
              style={{ background: colour == null ? 'transparent' : LAYER_STYLES[colour].color }}
            />
          </label>
        ))}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={draft.faded}
            onChange={(e) => setDraft({ ...draft, faded: e.target.checked })}
            className="h-4 w-4 accent-violet-400"
          />
          Grey out
        </label>
      </fieldset>
      {error ? (
        <p role="alert" className="text-xs text-red-200">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-full px-3 py-1.5 text-xs text-slate-300 transition hover:bg-white/10"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded-full border border-violet-300/40 bg-violet-500/20 px-3 py-1.5 text-xs font-medium text-violet-50 transition hover:bg-violet-400/30 disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save pin'}
        </button>
      </div>
    </form>
  )
}
