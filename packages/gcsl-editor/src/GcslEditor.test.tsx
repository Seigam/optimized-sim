// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { act, cleanup, render } from '@testing-library/react'
import { createRef, StrictMode } from 'react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { rotationOfState } from './doc'
import { GcslEditor, type GcslEditorHandle } from './GcslEditor'
import { sampleCharacters, sampleLocked, sampleRotation } from './testing'
import type { LockedConfig } from './types'

beforeAll(() => {
  // CodeMirror measures text through Range rects, which jsdom doesn't implement.
  Range.prototype.getClientRects ??= () => Object.assign([], { item: () => null }) as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
afterEach(cleanup)

function viewOf(container: HTMLElement): EditorView {
  const dom = container.querySelector<HTMLElement>('.cm-editor')
  const view = dom && EditorView.findFromDOM(dom)
  if (!view) throw new Error('no editor')
  return view
}

test('shows the full config, collapses the setup and edits only the rotation', () => {
  const onChange = vi.fn()
  const { container } = render(
    <GcslEditor
      locked={sampleLocked}
      rotation={sampleRotation}
      onRotationChange={onChange}
      characters={sampleCharacters}
    />,
  )
  const view = viewOf(container)
  expect(view.state.doc.lines).toBe(41)
  expect(view.state.doc.line(32).text).toBe('active raiden;')
  const fold = container.querySelector('.cm-gcsl-fold-button')
  expect(fold?.textContent).toBe('7–25  Xingqiu, Xiangling, Bennett · 19 lines · expand')
  expect(container.textContent).toContain('Enemy: Abyss 12-3 twins')
  expect(container.querySelector('.cm-content')?.getAttribute('aria-label')).toBe('gcsl script')

  // editing a locked line does nothing; editing the rotation reports the rotation
  act(() => view.dispatch({ changes: { from: 3, insert: 'x' }, userEvent: 'input.type' }))
  expect(onChange).not.toHaveBeenCalled()
  const line33 = view.state.doc.line(33)
  act(() => view.dispatch({ changes: { from: line33.to, insert: ' # loop' }, userEvent: 'input.type' }))
  expect(onChange).toHaveBeenLastCalledWith(sampleRotation.replace('while 1 {', 'while 1 { # loop'))

  // expanding the setup
  act(() => (fold as HTMLButtonElement).click())
  expect(container.querySelector('.cm-gcsl-fold-button')).toBeNull()
  expect(container.querySelector('.cm-gcsl-collapse')).not.toBeNull()
})

test('follows prop changes without echoing them', () => {
  const onChange = vi.fn()
  const { container, rerender } = render(
    <GcslEditor locked={sampleLocked} rotation={sampleRotation} onRotationChange={onChange} />,
  )
  const view = viewOf(container)
  rerender(<GcslEditor locked={sampleLocked} rotation="active bennett;" onRotationChange={onChange} />)
  expect(rotationOfState(view.state)).toBe('active bennett;')

  // a new locked part (e.g. a Workshop toggle) keeps the rotation
  const text = sampleLocked.text.replace('energy every interval=480,720 amount=1;\n', '')
  const locked: LockedConfig = {
    text,
    regions: {
      ...sampleLocked.regions,
      experiment: { from: 26, to: 27 },
      options: { from: 28, to: 28 },
      rotation: { from: 31, to: 40 },
    },
  }
  rerender(<GcslEditor locked={locked} rotation="active bennett;" onRotationChange={onChange} />)
  expect(rotationOfState(view.state)).toBe('active bennett;')
  expect(view.state.doc.toString()).not.toContain('energy every')
  expect(view.state.doc.line(31).text).toBe('active bennett;')
  expect(onChange).not.toHaveBeenCalled()
})

test('issues draw markers; the handle inserts and formats', () => {
  const ref = createRef<GcslEditorHandle>()
  const onChange = vi.fn()
  const { container } = render(
    <GcslEditor
      ref={ref}
      locked={sampleLocked}
      rotation={'active raiden;\nwhile 1 {\nraiden skill;\n}'}
      onRotationChange={onChange}
      characters={sampleCharacters}
      issues={[{ line: 34, message: 'Raiden skill waited', severity: 'warning' }]}
    />,
  )
  expect(container.querySelector('.cm-gcsl-line-warning')).not.toBeNull()
  expect(container.querySelector('.cm-gcsl-mark-warning')?.getAttribute('title')).toBe('Raiden skill waited')

  // the cursor starts at the beginning of the rotation (locked text is before it)
  act(() => ref.current?.insertAtCursor('# start\n'))
  expect(onChange).toHaveBeenLastCalledWith('# start\nactive raiden;\nwhile 1 {\nraiden skill;\n}')
  act(() => ref.current?.format())
  expect(onChange).toHaveBeenLastCalledWith('# start\nactive raiden;\nwhile 1 {\n  raiden skill;\n}')
})

test('StrictMode double mount keeps characters and issues', () => {
  const { container } = render(
    <StrictMode>
      <GcslEditor
        locked={sampleLocked}
        rotation={sampleRotation}
        onRotationChange={() => {}}
        characters={sampleCharacters}
        issues={[{ line: 35, message: 'w', severity: 'warning' }]}
      />
    </StrictMode>,
  )
  expect(container.querySelectorAll('.cm-editor')).toHaveLength(1)
  expect(container.querySelector('.cm-gcsl-el-electro')?.textContent).toBe('raiden')
  expect(container.querySelector('.cm-gcsl-line-warning')).not.toBeNull()
  expect(container.querySelector('.cm-gcsl-fold-button')?.textContent).toContain('Xingqiu, Xiangling, Bennett')
})
