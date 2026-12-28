import { test, expect, mock } from 'claude-code/testing'
import { bar, configDirOf, drawnRow, findTranscript, isStarDue, jumpNotice, noteJump, noteScroll, pickPrompt, rowKey, stepFrom, streamRequests, tick, transcriptCandidates, isClosedByHand, turnLine, wrapLines } from './index.tsx'

const SURFACES = ['terminal', 'desktop'] as const

const prompt = (text: string, onScreen: { first: number; last: number; of: number } | null) => ({
  text,
  origin: { kind: 'composer' as const },
  isExpanded: false,
  onScreen,
})

const pane = (placement: 'dock' | 'inline', bodyColumns = placement === 'dock' ? 4 : 60) => ({
  title: 'Prompts',
  isFocused: false,
  bodyColumns,
  placement,
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
})

test('the terminal dock draws a tick per prompt, other seats draw the text, presses route', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', ($, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  // Stand in for the engine's own drawing of a prompt row.
  on('ui.render', { component: 'UserMessage' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })

  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm1', props: prompt('first prompt', null) })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm2', props: prompt('second prompt', { first: 0, last: 3, of: 4 }) })

  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock') })
  expect((await rail.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual([' ─ ', ' ━ '])
  expect((await rail.press({ key: 'jump-1' }))?.element).toBe('jump-1')
  await rail.unmount()

  // The desktop has no band to reveal a card in, so its dock lists the text.
  const desktopDock = await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 40) })
  expect((await desktopDock.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['─ first prompt', '━ second prompt'])
  expect((await desktopDock.press({ key: 'jump-1' }))?.element).toBe('jump-1')
  await desktopDock.unmount()

  for (const surface of SURFACES) {
    const list = await $.ui.mount({ plugin: 'prompt-rail', surface, component: 'Pane', requestId: 'prompt-rail', props: pane('inline') })
    expect((await list.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['─ first prompt', '━ second prompt'])
    await list.unmount()
  }
})

const BAND = { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} }

const drawPrompts = async ($: any, on: any, below?: string) => {
  on('ui.render', { component: 'UserMessage' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })
  // Stand in for the engine's empty band when the plugin passes it on, or for
  // the line a mod after this one draws there.
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => {
    const { Box, Text } = $.ui.resolve(e)
    return below === undefined ? <Box /> : <Text>{below}</Text>
  })
  // Stand in for the engine's own hint line under the prompt.
  on('ui.render', { component: 'PromptHint' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.hint}</Text>
  })
  mock.store(on)
  on('config.set', ($: any, e: any) => ({ value: e.value }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm1', props: prompt('first prompt', null) })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm2', props: prompt('second prompt', { first: 0, last: 3, of: 4 }) })
}

const HINT = { isDraft: false, isWorking: false, hint: '(shift+tab to cycle)' }
const hintLine = ($: any, surface: 'terminal' | 'desktop' = 'terminal', columns = 80) =>
  $.ui.mount({ plugin: 'prompt-rail', surface, component: 'PromptHint', viewport: { columns, rows: 40 }, props: HINT })

test('a narrow vertical rail leaves the prompt text to hidden cards in the band', async ($, on) => {
  await drawPrompts($, on)
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 4) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.find({ key: 'card-0' }))?.props.display).toBe('none')
  expect(await band.find({ type: 'Text', text: /first prompt/ })).toBeDefined()
})

test('a wide vertical rail shows each prompt beside its tick and keeps the band empty', async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 37) })
  expect((await rail.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual([' ─ first prompt', ' ━ second prompt'])
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ key: 'card-0' })).toBeUndefined()
})

test('wide characters are cut by the cells they take', async ($, on) => {
  await drawPrompts($, on)
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm3', props: prompt('日本語のプロンプト', null) })
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 12) })
  expect((await rail.findAll({ type: 'Button' })).map(b => b.props.label)[2]).toBe(' ─ 日本語…')
})

test('/prompt-rail horizontal draws a text line over one row of bars, heavy where being read', async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  // One bar per prompt, the one on screen heavy.
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['│', '┃'])
  // The text line, above the bars, shows the prompt on screen until a bar is hovered.
  const drawn = await band.findAll({})
  const line = drawn.findIndex((node: any) => node.type === 'Text' && /^#2 second prompt$/.test(String(node.text)))
  expect(line).toBeGreaterThanOrEqual(0)
  expect(line).toBeLessThan(drawn.findIndex((node: any) => node.type === 'Button'))
  expect((await band.find({ key: 'card-0' }))?.props.display).toBe('none')
  expect((await band.press({ key: 'jump-0' }))?.element).toBe('jump-0')
})

test('/prompt-rail below keeps the engine\'s hint line and draws a row of bars under it', async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  const line = await hintLine($)
  // The engine's line first, as the engine draws it, then the rail's own row.
  const drawn = await line.findAll({})
  const engine = drawn.findIndex((node: any) => node.type === 'Text' && node.text === '(shift+tab to cycle)')
  expect(engine).toBeGreaterThanOrEqual(0)
  expect(engine).toBeLessThan(drawn.findIndex((node: any) => node.type === 'Button'))
  // A step back, one bar per prompt with the one on screen heavy, and no step
  // forward from the newest.
  const buttons = await line.findAll({ type: 'Button' })
  expect(buttons.map((b: any) => b.props.key)).toEqual(['step-prev', 'jump-0', 'jump-1'])
  expect(buttons.map((b: any) => b.props.label)).toEqual(['‹', '│', '┃'])
  // Beside the bars, the prompt being read and how many there are; a hovered
  // bar's card painted over it.
  expect(await line.find({ type: 'Text', text: /^#2\/2 second prompt$/ })).toBeDefined()
  expect((await line.find({ key: 'card-0' }))?.props.display).toBe('none')
  expect((await line.press({ key: 'jump-0' }))?.element).toBe('jump-0')
  expect((await line.press({ key: 'step-prev' }))?.element).toBe('step-prev')
})

test('below leaves the band above the prompt to the other mods on the terminal', async ($, on) => {
  await drawPrompts($, on, 'another mod')
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.findAll({ type: 'Button' })).toEqual([])
  expect(await band.find({ type: 'Text', text: 'another mod' })).toBeDefined()
})

test('on the desktop below keeps the rail in the band and the hint line as the engine has it', async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  const line = await hintLine($, 'desktop')
  expect(await line.findAll({ type: 'Button' })).toEqual([])
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).map((b: any) => b.props.key)).toEqual(['jump-0', 'jump-1'])
})

test('the hint line is the engine\'s alone in the other modes', async ($, on) => {
  await drawPrompts($, on)
  for (const mode of ['horizontal', 'vertical', 'off']) {
    await $.command.run({ command: 'prompt-rail', args: mode })
    const line = await hintLine($)
    expect(await line.findAll({ type: 'Button' })).toEqual([])
    expect(await line.find({ type: 'Text', text: '(shift+tab to cycle)' })).toBeDefined()
    await line.unmount()
  }
})

test('a narrow hint line keeps a window of bars around the prompt being read', async ($, on) => {
  await drawPrompts($, on)
  for (let i = 3; i <= 12; i++) {
    await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: `m${i}`, props: prompt(`prompt ${i}`, null) })
  }
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  const line = await hintLine($, 'terminal', 20)
  const keys = (await line.findAll({ type: 'Button' })).map((b: any) => String(b.props.key))
  // Prompt 2 is on screen: the window starts at the first, a step either way.
  expect(keys[0]).toBe('step-prev')
  expect(keys.at(-1)).toBe('step-next')
  const bars = keys.filter(key => key.startsWith('jump-'))
  expect(bars[0]).toBe('jump-0')
  expect(bars.length).toBeLessThan(12)
  expect(bars).toContain('jump-1')
})

test("below, the rail's row leaves the hint line once a subagent's transcript is in view", async ($, on) => {
  const clock = mock.clock(on)
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  const line = await hintLine($)
  expect((await line.findAll({ type: 'Button' })).length).toBeGreaterThan(0)
  // The band is drawn again as the view switches; the hint line has no view of its own.
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, view: { agentId: 'ag1' } } })
  await clock.advance(0)
  expect(await line.findAll({ type: 'Button' })).toEqual([])
  expect(await line.find({ type: 'Text', text: '(shift+tab to cycle)' })).toBeDefined()
})

test('/prompt-rail <mode> answers with a picture of where the rail sits by the prompt', async ($, on) => {
  await drawPrompts($, on)
  const picture = async (mode: string) => String((await $.command.run({ command: 'prompt-rail', args: mode }))?.text ?? '').split('\n')
  const at = (lines: string[], pattern: RegExp) => lines.findIndex(line => pattern.test(line))
  const below = await picture('below')
  expect(at(below, /❯/)).toBeGreaterThanOrEqual(0)
  expect(at(below, /← the rail/)).toBeGreaterThan(at(below, /❯/))
  const above = await picture('horizontal')
  expect(at(above, /← the rail/)).toBeGreaterThanOrEqual(0)
  expect(at(above, /← the rail/)).toBeLessThan(at(above, /❯/))
  const vertical = await picture('vertical')
  expect(at(vertical, /← the rail/)).toBeGreaterThanOrEqual(0)
  expect(await picture('off')).toEqual(['off'])
})

test('with no prompt on screen the text line shows the newest one and no bar is heavy', async ($, on) => {
  on('ui.render', { component: 'UserMessage' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })
  // Stand in for the engine's empty band when the plugin passes it on.
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => $.ui.resolve(e).Box({}))
  mock.store(on)
  on('config.set', ($: any, e: any) => ({ value: e.value }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({}))
  on('ui.toast', () => ({ value: undefined }))
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm1', props: prompt('first prompt', null) })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm2', props: prompt('second prompt', null) })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  // An empty line reads as a broken rail; the heavy bar still means "being read".
  expect(await band.find({ type: 'Text', text: /^#2 second prompt$/ })).toBeDefined()
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['│', '│'])
})

test('the horizontal band rings its bars, starting on the one being read, and shows the ringed card for a while', async ($, on) => {
  const clock = mock.clock(on)
  const moves: (string | undefined)[] = []
  // Stand in for the engine moving the ring, for every plugin's element: an
  // event naming another plugin reaches a hook that names `*`.
  on('ui.focus', { plugin: '*' }, ($: any, e: any) => {
    moves.push(e.element)
    return {}
  })
  await drawPrompts($, on)
  const focus = (plugin: string, element: string) =>
    $.ui.focus({ component: 'AbovePrompt', requestId: 'above-prompt', plugin, element, origin: { kind: 'person' } })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  // The ring starts on the bar of the prompt being read.
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.autoFocus)).toEqual([undefined, true])
  expect((await focus('prompt-rail', 'jump-0')).deny).toBeUndefined()
  expect(moves).toEqual(['jump-0'])
  // The text line follows the ring, not the prompt being read.
  expect(await band.find({ type: 'Text', text: /^#1 first prompt/ })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /^#2 second prompt$/ })).toBeUndefined()
  // No event says the ring left the band, so the card gives way in time.
  await clock.advance(4000)
  expect(await band.find({ type: 'Text', text: /^#2 second prompt$/ })).toBeDefined()
  // Another plugin's element in the band moves it.
  await focus('survey', 'yes')
  expect(moves).toEqual(['jump-0', 'yes'])
})

// The desktop paints an absolutely placed card with no background of its own
// and draws text in a proportional face, so a card laid over the line lets the
// text beneath show through.
const isDimLabel = (node: any, text: RegExp) => node.type === 'Text' && node.props?.dimColor === true && text.test(String(node.text))

test('the desktop band reveals a hovered card on a line with nothing beneath it, and names the prompt being read beside the bars', async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  const drawn = await band.findAll({})
  expect(drawn.filter((node: any) => node.props?.position === 'absolute')).toEqual([])
  expect((await band.find({ key: 'card-0' }))?.props.display).toBe('none')
  expect((await band.find({ key: 'card-1' }))?.props.display).toBe('none')
  const label = drawn.findIndex((node: any) => isDimLabel(node, /^#2 second prompt$/))
  expect(label).toBeGreaterThan(drawn.findIndex((node: any) => node.type === 'Button'))
  // The desktop rings a bar of its own accord beside the hovered one: no ring at rest.
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.autoFocus)).toEqual([undefined, undefined])
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['│', '┃'])
})

test('on the desktop a ringed bar paints no card over the line a hovered one reveals', async ($, on) => {
  mock.clock(on)
  on('ui.focus', () => ({}))
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  await $.ui.focus({ component: 'AbovePrompt', requestId: 'above-prompt', plugin: 'prompt-rail', element: 'jump-0', origin: { kind: 'person' } })
  // The hidden card of the first prompt alone holds its text.
  expect((await band.findAll({ type: 'Text', text: /^#1 first prompt/ })).length).toBe(1)
  expect((await band.findAll({})).some((node: any) => isDimLabel(node, /^#2 second prompt$/))).toBe(true)
})

test('on the desktop the band keeps the focus ring off its bars, so a clicked bar does not stay lit beside a hovered one', async ($, on) => {
  mock.clock(on)
  const moves: (string | undefined)[] = []
  on('ui.focus', ($: any, e: any) => {
    moves.push(e.element)
    return {}
  })
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'AbovePrompt', props: BAND })
  const ringed = await $.ui.focus({ component: 'AbovePrompt', requestId: 'above-prompt', plugin: 'prompt-rail', element: 'jump-0', origin: { kind: 'person' } })
  expect(ringed.deny).toBeDefined()
  expect(moves).toEqual([])
})

test('on the desktop the bars leave room beside them for the prompt being read', async ($, on) => {
  mock.clock(on)
  await drawPrompts($, on)
  for (let n = 3; n <= 25; n++) {
    await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: `m${n}`, props: prompt(`prompt number ${n}`, null) })
  }
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const bodyColumns = 30
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'desktop', component: 'AbovePrompt', props: { ...BAND, bodyColumns } })
  const drawn = await band.findAll({})
  const bars = drawn.filter((node: any) => node.type === 'Button').length
  const marks = drawn.filter((node: any) => node.type === 'Text' && (node.text === '‹' || node.text === '›' || node.text === ' ')).length
  const label = drawn.find((node: any) => isDimLabel(node, /^#2 /))
  expect(label).toBeDefined()
  // The bars, their marks, a gap and the label fit the band's width, inset aside.
  expect(bars + marks + 1 + [...String(label.text)].length).toBeLessThanOrEqual(bodyColumns - 2 - 2)
  expect(String(label.text)).toMatch(/^#2 second/)
})

// Each plugin's row of the band is its own, stacked by core: the rail keeps
// what is beneath it in its row, and moves its row last, so the bars stay
// beside the prompt below every other mod's row.
test('the band keeps what is beneath the rail in its row', async ($, on) => {
  mock.clock(on)
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ plugin: 'prompt-rail', surface, component: 'AbovePrompt', props: BAND })
    expect(await band.keepsBeneath()).toBe(true)
    await band.unmount()
  }
  // A vertical rail too narrow to reveal beside its ticks keeps hidden cards in the band.
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 4) })
  expect(await (await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })).keepsBeneath()).toBe(true)
})

test('the rail row goes below every other mod row in the band', async ($, on) => {
  const order: string[][] = []
  // Stand in for core stacking the rows it is handed.
  on('ui.render', { component: 'AbovePromptList', plugin: '*' }, ($: any, e: any) => {
    order.push(e.props.rows.map((row: any) => row.plugin))
    return $.ui.resolve(e).Box({})
  })
  const row = (plugin: string, text: string) => ({ plugin, tree: { type: 'Text' as const, props: {}, children: [text] } })
  const rows = [row('prompt-rail', 'bars'), row('cache-meter', 'cache 98% · 3:41'), row('other', 'other mod')]
  const { view, scroll, hasSurvey, isWorking, maxRows, bodyColumns } = BAND
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePromptList', props: { view, scroll, hasSurvey, isWorking, maxRows, bodyColumns, isCollapsed: false, rows } })
  expect(order.at(-1)).toEqual(['cache-meter', 'other', 'prompt-rail'])
})

test('a command names a prompt by number, first, last or the words it holds', () => {
  const texts = ['fix the build', 'add tests', 'Fix the docs']
  expect([pickPrompt('2', texts), pickPrompt('#3', texts), pickPrompt('4', texts), pickPrompt('0', texts)]).toEqual([1, 2, -1, -1])
  expect([pickPrompt('first', texts), pickPrompt('last', texts), pickPrompt('last', [])]).toEqual([0, 2, -1])
  // The newest that holds the words, case aside.
  expect([pickPrompt('find fix the', texts), pickPrompt('find nothing', texts)]).toEqual([2, -1])
  expect([pickPrompt('vertical', texts), pickPrompt('', texts), pickPrompt('find', texts)]).toEqual([undefined, undefined, undefined])
})

test('the vertical pane keeps the focus ring off its rows, the engine\'s own stops aside', async ($, on) => {
  const moves: (string | undefined)[] = []
  // Stand in for the engine moving the ring.
  on('ui.focus', ($: any, e: any) => {
    moves.push(e.element ?? 'engine stop')
    return {}
  })
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // A ringed row beside the row under the pointer lights two rows at once;
  // a click still presses, and next and prev are the keyboard route.
  const ringed = await $.ui.focus({ component: 'Pane', requestId: 'prompt-rail', plugin: 'prompt-rail', element: 'jump-0', origin: { kind: 'person' } })
  expect(ringed.deny).toBeDefined()
  expect(moves).toEqual([])
  // The pane's close mark is the engine's, so the ring still reaches it.
  await $.ui.focus({ component: 'Pane', requestId: 'prompt-rail', origin: { kind: 'person' } })
  expect(moves).toEqual(['engine stop'])
})

test('with several prompts on screen only the topmost one is heavy', async ($, on) => {
  await drawPrompts($, on)
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm3', props: prompt('third prompt', { first: 0, last: 1, of: 2 }) })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  // m2 and m3 both show; m2 is the one being read.
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['│', '┃', '│'])
  expect(await band.find({ type: 'Text', text: /^#2 second prompt$/ })).toBeDefined()
})

// A transcript JSONL from rows given in order; each row's parent is the one
// before it unless it names its own (`parentUuid`, null at a chain's root).
const jsonl = (rows: Record<string, unknown>[]) =>
  rows
    .map((row, i) => JSON.stringify({ parentUuid: i === 0 ? null : rows[i - 1]?.uuid, ...row }))
    .join('\n')

const TRANSCRIPT = jsonl([
  { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first stored prompt' } },
  {
    type: 'assistant',
    uuid: 'a1',
    message: { role: 'assistant', content: [{ type: 'text', text: 'reply' }, { type: 'tool_use', id: 't1', name: 'Bash', input: {} }] },
  },
  { type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
  { type: 'user', uuid: 'u2', message: { role: 'user', content: '<div> why does this overflow?' } },
  { type: 'user', uuid: 'c1', message: { role: 'user', content: '<command-name>/prompt-rail</command-name>' } },
  { type: 'user', uuid: 'u3', message: { role: 'user', content: 'continue' } },
  { type: 'user', uuid: 'u4', message: { role: 'user', content: 'continue' } },
])

// alpha -> beta -> gamma, then /rewind to before beta and delta sent instead.
const FORKED = jsonl([
  { type: 'user', uuid: 'p1', message: { role: 'user', content: 'alpha' } },
  { type: 'assistant', uuid: 'q1', message: { role: 'assistant', content: [{ type: 'text', text: 'alpha' }] } },
  { type: 'user', uuid: 'p2', message: { role: 'user', content: 'beta' } },
  { type: 'assistant', uuid: 'q2', message: { role: 'assistant', content: [{ type: 'text', text: 'beta' }] } },
  { type: 'user', uuid: 'p3', message: { role: 'user', content: 'gamma' } },
  { type: 'assistant', uuid: 'q3', message: { role: 'assistant', content: [{ type: 'text', text: 'gamma' }] } },
  { type: 'user', uuid: 'p4', parentUuid: 'q1', message: { role: 'user', content: 'delta' } },
  { type: 'assistant', uuid: 'q4', message: { role: 'assistant', content: [{ type: 'text', text: 'delta' }] } },
  { type: 'system', uuid: 's1' },
])

// A prompt, then /compact: the boundary starts a new chain whose logical parent
// is the last row before it.
const COMPACTED = jsonl([
  { type: 'user', uuid: 'p1', message: { role: 'user', content: 'before compact' } },
  { type: 'assistant', uuid: 'q1', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  { type: 'system', uuid: 'b1', parentUuid: null, logicalParentUuid: 'q1', subtype: 'compact_boundary' },
  { type: 'user', uuid: 'p2', message: { role: 'user', content: 'after compact' } },
])

// An auto-compaction whose boundary names a logical parent that was never
// written to the file; its preserved segment still ends at the last row before
// it.
const COMPACTED_UNWRITTEN_PARENT = jsonl([
  { type: 'user', uuid: 'p1', message: { role: 'user', content: 'before compact' } },
  { type: 'assistant', uuid: 'q1', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  {
    type: 'system',
    uuid: 'b1',
    parentUuid: null,
    logicalParentUuid: 'unwritten',
    subtype: 'compact_boundary',
    compactMetadata: { trigger: 'auto', preservedSegment: { headUuid: 'p1', anchorUuid: 's1', tailUuid: 'q1' } },
  },
  { type: 'user', uuid: 'p2', message: { role: 'user', content: 'after compact' } },
])

// What the world beneath the plugin holds and counts: the transcript file's
// text (a test may change it), how often the plugin read it, how often it
// asked for a redraw of everything it hooks and of the rail alone, the
// settings it wrote, and the panes it opened or closed.
type Beneath = {
  transcript: string
  mtimeMs: number
  reads: number
  invalidations: number
  railRedraws: number
  settings: Map<string, unknown>
  panes: string[]
  commands: unknown[]
  toasts: string[]
  // Whether the surface draws the pane it is asked to open, and each line the
  // plugin pinned as its status (undefined for a clear).
  placed: boolean
  status: (string | undefined)[]
  // The transcript's path, as the engine names it.
  path: string
  // Each reader the plugin spawned, as its argv and its env, and whether
  // spawning fails (the desktop app and SDK hosts run no processes) or only
  // `tail` cannot start (a Windows PATH without Git's tools).
  spawns: string[][]
  spawnEnvs: (Record<string, string> | undefined)[]
  spawnFails: boolean
  noTail: boolean
  // The session's id ($.session.id()), and whether the transcript is not
  // written yet (a fresh session's file comes with its first prompt).
  sessionId: string
  isMissing: boolean
}
const beneath = (transcript = TRANSCRIPT): Beneath => ({
  transcript,
  mtimeMs: 1,
  reads: 0,
  invalidations: 0,
  railRedraws: 0,
  settings: new Map(),
  panes: [],
  commands: [],
  toasts: [],
  placed: true,
  status: [],
  path: '/t/s1.jsonl',
  spawns: [],
  spawnEnvs: [],
  spawnFails: false,
  noTail: false,
  sessionId: 's1',
  isMissing: false,
})

const bytes = (text: string) => new TextEncoder().encode(text)
// The engine's cap on one $.fs.read.
const READ_CAP = 4 * 1024 * 1024

// The world beneath the plugin for a session whose transcript is TRANSCRIPT,
// with a store in memory the test can read.
const world = (on: any, initial: Record<string, unknown> = {}, transcript = TRANSCRIPT, disk: Beneath = beneath(transcript)) => {
  const store = new Map<string, unknown>(Object.entries(initial))
  on('store.get', ($: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', ($: any, e: any) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', ($: any, e: any) => {
    store.delete(e.key)
    return { value: undefined }
  })
  // The engine resolves a path that is not absolute on its own host against
  // the working directory, as a Windows path is on Linux: the end still names
  // the transcript.
  const isTranscript = (path: string) => path === disk.path || path.endsWith(disk.path)
  on('fs.read', ($: any, e: any) => {
    disk.reads++
    if (bytes(disk.transcript).length > READ_CAP) return { deny: 'over 4 MiB' }
    return { value: isTranscript(e.path) ? disk.transcript : '' }
  })
  on('fs.stat', ($: any, e: any) =>
    disk.isMissing && isTranscript(e.path)
      ? { deny: `ENOENT: no such file or directory, lstat '${e.path}'` }
      : { value: { kind: 'file', size: isTranscript(e.path) ? bytes(disk.transcript).length : 0, mtimeMs: disk.mtimeMs, isLink: false } },
  )
  // `tail -c +N path`, or PowerShell reading from $env:PROMPT_RAIL_AT: the
  // file's bytes from there on, in pieces of a megabyte or so, as a child's
  // output arrives.
  on('process.spawn', async function* ($: any, e: any) {
    disk.spawns.push([...e.argv])
    disk.spawnEnvs.push(e.env)
    if (disk.spawnFails) throw new Error('no processes here')
    if (disk.noTail && e.argv[0] === 'tail') throw new Error("tail failed to start: ENOENT: Command 'tail' not found")
    const from = e.argv[0] === 'tail' ? Number(String(e.argv[2]).slice(1)) - 1 : Number(e.env?.PROMPT_RAIL_AT)
    if (!Number.isInteger(from)) throw new Error(`a reader this stub does not know: ${e.argv.join(' ')}`)
    const text = new TextDecoder().decode(bytes(disk.transcript).slice(from))
    for (let i = 0; i < text.length; i += 1 << 20) yield { stream: 'stdout', text: text.slice(i, i + (1 << 20)) }
    return { value: { code: 0, signal: null } }
  })
  on('ui.invalidate', () => {
    disk.invalidations++
    return { value: undefined }
  })
  on('state.set', ($: any, e: any, next: any) => {
    disk.railRedraws++
    return next(e)
  })
  on('session.id', () => ({ value: disk.sessionId }))
  on('classic.SessionStart', () => ({}))
  on('classic.Stop', () => ({}))
  on('session.start', ($: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', ($: any, e: any) => {
    disk.commands.push(e)
    return { value: { command: e.name } }
  })
  on('config.set', ($: any, e: any) => {
    disk.settings.set(e.key, e.value)
    return { value: e.value }
  })
  on('ui.open', ($: any, e: any) => {
    disk.panes.push(`open ${e.id}`)
    return { value: disk.placed ? { isPlaced: true } : { isPlaced: false, reason: 'the terminal is 100 columns wide' } }
  })
  on('ui.status', ($: any, e: any) => {
    disk.status.push(e.text)
    return { value: undefined }
  })
  on('ui.close', ($: any, e: any) => {
    disk.panes.push(`close ${e.id}`)
    return { value: undefined }
  })
  on('ui.toast', ($: any, e: any) => {
    disk.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.render', { component: 'UserMessage' }, ($: any, e: any) => $.ui.resolve(e).Text({ children: e.props.text }))
  on('ui.render', { component: 'ToolUse' }, ($: any, e: any) => $.ui.resolve(e).Text({ children: e.props.tool }))
  on('ui.render', { component: 'AssistantMessage' }, ($: any, e: any) => $.ui.resolve(e).Text({ children: 'reply' }))
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => $.ui.resolve(e).Box({}))
  return store
}

const railLabels = async ($: any) => {
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 40) })
  const labels = (await rail.findAll({ type: 'Button' })).map((b: any) => String(b.props.label).slice(3))
  await rail.unmount()
  return labels
}

// A transcript over the engine's read cap: a prompt, a tool call whose
// result is 4.5 MB, then more prompts. Every row ends with a newline, as the
// engine writes them.
const BULK = 'x'.repeat(4.5 * 1024 * 1024)
const bigRows = (more: Record<string, unknown>[] = []) => [
  { type: 'user', uuid: 'p1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'first' } },
  { type: 'assistant', uuid: 'b1', timestamp: '2026-09-24T00:00:05.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/w/big.log' } }] } },
  { type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: BULK }] } },
  { type: 'assistant', uuid: 'b2', timestamp: '2026-09-24T00:00:20.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'read it' }] } },
  { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 20000 },
  { type: 'user', uuid: 'p2', timestamp: '2026-09-24T00:01:00.000Z', message: { role: 'user', content: '二番目のプロンプト' } },
  ...more,
]
const bigFile = (rows: Record<string, unknown>[]) => `${jsonl(rows)}\n`
const bigWorld = (on: any, rows = bigRows()) => {
  const disk = beneath(bigFile(rows))
  world(on, {}, disk.transcript, disk)
  return { disk, clock: mock.clock(on) }
}
const stop = ($: any) => $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })

test('a transcript over 4 MiB is listed in its order, with turn details, without $.fs.read', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト'])
  expect(disk.reads).toBe(0)
  expect(disk.spawns).toEqual([['tail', '-c', '+1', '/t/s1.jsonl']])
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await drawRow($, 'p1', 'first', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 20s · 1 tool\s*$/ })).toBeDefined()
})

test('a later read of a large transcript asks only for the bytes after the last row', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  const before = bytes(disk.transcript).length
  const lastRow = bytes(`${JSON.stringify({ parentUuid: 'd1', ...bigRows()[5] })}\n`).length
  disk.transcript = bigFile(bigRows([{ type: 'user', uuid: 'p3', message: { role: 'user', content: 'third' } }]))
  disk.mtimeMs = 2
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト', 'third'])
  // It starts at the last row read, to check the file still holds it there.
  expect(disk.spawns[1]).toEqual(['tail', '-c', `+${before - lastRow + 1}`, '/t/s1.jsonl'])
})

test('a row torn at the end of a large transcript is listed once it is whole', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  const whole = bigFile(bigRows([{ type: 'user', uuid: 'p3', message: { role: 'user', content: 'third' } }]))
  disk.transcript = whole.slice(0, whole.length - 20)
  disk.mtimeMs = 2
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト'])
  disk.transcript = whole
  disk.mtimeMs = 3
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト', 'third'])
})

test('a large transcript rewritten under the rail is read again from its start', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  // Same size or larger, but no longer the rows read: a replaced file.
  disk.transcript = bigFile(bigRows().map(row => (row.uuid === 'p2' ? { ...row, uuid: 'q2', message: { role: 'user', content: 'replaced prompt' } } : row)))
  disk.mtimeMs = 2
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', 'replaced prompt'])
})

test('a rewind appended to a large transcript drops the abandoned prompt', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  disk.transcript = bigFile(bigRows([{ type: 'user', uuid: 'p3', parentUuid: 'd1', message: { role: 'user', content: 'instead' } }]))
  disk.mtimeMs = 2
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', 'instead'])
})

test('where no process can run, a large transcript leaves the drawn list and says so once', async ($, on) => {
  const { disk, clock } = bigWorld(on)
  disk.spawnFails = true
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await clock.settle()
  // The engine drops a toast before the session is bound: the warning waits
  // for session.start.
  expect(disk.toasts.filter(text => text.includes('too large'))).toHaveLength(0)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.toasts.filter(text => text.includes('too large'))).toHaveLength(1)
  await drawRow($, 'p2', '二番目のプロンプト')
  disk.mtimeMs = 2
  await stop($)
  disk.mtimeMs = 3
  await stop($)
  await clock.settle()
  expect(await railLabels($)).toEqual(['二番目のプロンプト'])
  expect(disk.toasts.filter(text => text.includes('too large'))).toHaveLength(1)
})

test('a large transcript is read with tail, and on Windows, where tail is not a given, PowerShell stands by', () => {
  expect(streamRequests('/t/s1.jsonl', 0)).toEqual([{ argv: ['tail', '-c', '+1', '/t/s1.jsonl'] }])
  expect(streamRequests('/t/s1.jsonl', 4096)).toEqual([{ argv: ['tail', '-c', '+4097', '/t/s1.jsonl'] }])
  const path = "C:\\Users\\o'brien\\.claude\\projects\\s1.jsonl"
  const [tail, powershell] = streamRequests(path, 4096)
  expect(tail).toEqual({ argv: ['tail', '-c', '+4097', path] })
  expect(powershell?.argv.slice(0, 4)).toEqual(['powershell', '-NoProfile', '-NonInteractive', '-Command'])
  // The path and the position reach the script through its environment, not
  // its text: a quote in a directory's name, curly or straight, cannot end
  // the string or run anything.
  expect(powershell?.env).toEqual({ PROMPT_RAIL_FILE: path, PROMPT_RAIL_AT: '4096' })
  expect(powershell?.argv[4]).not.toContain('brien')
  expect(powershell?.argv[4]).toContain("$ErrorActionPreference = 'Stop'")
  expect(powershell?.argv[4]).toContain("[IO.File]::Open($env:PROMPT_RAIL_FILE, 'Open', 'Read', 'ReadWrite, Delete')")
  expect(powershell?.argv[4]).toContain('[long]$env:PROMPT_RAIL_AT')
  expect(powershell?.argv[4]).toMatch(/try \{ .*CopyTo\(\[Console\]::OpenStandardOutput\(\)\) \} finally \{ \$f\.Dispose\(\) \}/)
  expect(streamRequests('\\\\nas\\home\\s1.jsonl', 0)).toHaveLength(2)
})

test('on Windows, where tail cannot start, a large transcript is streamed by PowerShell from where tail would have', async ($, on) => {
  const path = "C:\\Users\\o'brien\\.claude\\projects\\s1.jsonl"
  const disk = { ...beneath(bigFile(bigRows())), path, noTail: true }
  world(on, {}, disk.transcript, disk)
  const clock = mock.clock(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: path })
  await clock.settle()
  expect(disk.spawns.map(argv => argv[0])).toEqual(['tail', 'powershell'])
  expect(disk.spawnEnvs[1]).toEqual({ PROMPT_RAIL_FILE: path, PROMPT_RAIL_AT: '0' })
  expect(disk.toasts).toEqual([])
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト'])
  // A later read asks PowerShell for the bytes after the last row, as it asks tail.
  const before = bytes(disk.transcript).length
  const lastRow = bytes(`${JSON.stringify({ parentUuid: 'd1', ...bigRows()[5] })}\n`).length
  disk.transcript = bigFile(bigRows([{ type: 'user', uuid: 'p3', message: { role: 'user', content: 'third' } }]))
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: path, stop_hook_active: false })
  await clock.settle()
  expect(await railLabels($)).toEqual(['first', '二番目のプロンプト', 'third'])
  expect(disk.spawnEnvs.at(-1)).toEqual({ PROMPT_RAIL_FILE: path, PROMPT_RAIL_AT: String(before - lastRow) })
})

test('the session start remembers its transcript under its own key', async ($, on) => {
  const store = world(on, { 'transcript:s0': { path: '/t/s0.jsonl', at: 1 } })
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect((store.get('transcript:s1') as any)?.path).toBe('/t/s1.jsonl')
  // Another session's entry is left alone: no shared map is rewritten.
  expect(store.get('transcript:s0')).toEqual({ path: '/t/s0.jsonl', at: 1 })
})

test('a reload lists the prompts again from the remembered transcript', async ($, on) => {
  // A reloaded module has no list; session.start fires again and rebuilds it.
  world(on, { 'transcript:s1': { path: '/t/s1.jsonl', at: 1 } })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).length).toBe(4)
})

// Under a security default seated above the plugins a person installs, the
// classic hooks that name the transcript are passed over: the rail finds the
// file where the engine files it, under the config folder its own install
// sits in.
test('the config folder is the one a marketplace install sits under, in its own spelling', () => {
  expect(configDirOf('/Users/me/.claude/plugins/cache/oikon48/prompt-rail/0.8.2')).toEqual({ dir: '/Users/me/.claude', sep: '/' })
  // CLAUDE_CONFIG_DIR moves the plugins with it.
  expect(configDirOf('/opt/cc/plugins/cache/oikon48/prompt-rail/0.8.2')).toEqual({ dir: '/opt/cc', sep: '/' })
  expect(configDirOf('C:\\Users\\me\\.claude\\plugins\\cache\\oikon48\\prompt-rail\\0.8.2')).toEqual({ dir: 'C:\\Users\\me\\.claude', sep: '\\' })
  // Loaded from a folder of its own (--plugin-dir): no config folder to look under.
  expect(configDirOf('/Users/me/src/prompt-rail/plugins/prompt-rail')).toBeUndefined()
})

test('a transcript is looked for under the project folder named after the working directory', () => {
  const posix = { dir: '/Users/me/.claude', sep: '/' }
  expect(transcriptCandidates(posix, '/Users/me/src/github.com/me/my_app', 's1')).toEqual(['/Users/me/.claude/projects/-Users-me-src-github-com-me-my-app/s1.jsonl'])
  const windows = { dir: 'C:\\Users\\me\\.claude', sep: '\\' }
  expect(transcriptCandidates(windows, 'C:\\Users\\me\\app', 's1')).toEqual(['C:\\Users\\me\\.claude\\projects\\C--Users-me-app\\s1.jsonl'])
})

test('a project folder name over 200 characters is matched by its cut, the engine adding a hash after it', () => {
  const posix = { dir: '/h/.claude', sep: '/' }
  const long = `/w/${'a'.repeat(240)}`
  const cut = `-w-${'a'.repeat(197)}`
  // The hash is the engine's own: with no folders listed, nothing to name.
  expect(transcriptCandidates(posix, long, 's1')).toEqual([])
  expect(transcriptCandidates(posix, long, 's1', [`${cut}-k3j9`, `${cut}a-x`, 'other', `${cut}-z1`])).toEqual([
    `/h/.claude/projects/${cut}-k3j9/s1.jsonl`,
    `/h/.claude/projects/${cut}-z1/s1.jsonl`,
  ])
})

// The disk findTranscript probes: the session's directories, the files that
// exist, and the folders under the config folder's `projects`. Each probe of
// a file is recorded.
const CONFIG_ROOT = '/h/.claude/plugins/cache/oikon48/prompt-rail/0.8.2'
const PROJECTS = '/h/.claude/projects'
type ProbeDisk = { files?: string[]; folders?: string[]; cwd?: string; root?: string }
const probeOf = ({ files = [], folders = [], cwd = '/w/app', root = cwd }: ProbeDisk = {}) => {
  const probes: string[] = []
  const probe = {
    dirs: async () => [cwd, root],
    exists: async (path: string) => {
      probes.push(path)
      return files.includes(path)
    },
    folders: async (path: string) => (path === PROJECTS ? folders : []),
  }
  return { probe, probes }
}

test('a transcript on disk is found under the folder of the directory the session started in', async () => {
  const { probe } = probeOf({ files: [`${PROJECTS}/-w-app/s1.jsonl`] })
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', '/w/app')).toBe(`${PROJECTS}/-w-app/s1.jsonl`)
})

test('a session that moved is found under the folder of the directory it is in now', async () => {
  const { probe } = probeOf({ files: [`${PROJECTS}/-w-other/s1.jsonl`], cwd: '/w/other' })
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', '/w/app')).toBe(`${PROJECTS}/-w-other/s1.jsonl`)
})

test("a fresh session's transcript, not written yet, is taken where its starting directory files it", async () => {
  const { probe, probes } = probeOf({ cwd: '/w/other', root: '/w' })
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', '/w/app')).toBe(`${PROJECTS}/-w-app/s1.jsonl`)
  expect(probes).toEqual([`${PROJECTS}/-w-app/s1.jsonl`, `${PROJECTS}/-w-other/s1.jsonl`, `${PROJECTS}/-w/s1.jsonl`])
})

test('a folder name the engine cut is found among the projects folders that start with its cut', async () => {
  const long = `/w/${'a'.repeat(240)}`
  const cut = `-w-${'a'.repeat(197)}`
  const { probe } = probeOf({ files: [`${PROJECTS}/${cut}-z1/s1.jsonl`], folders: [`${cut}-k3j9`, 'other', `${cut}-z1`], cwd: long })
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', long)).toBe(`${PROJECTS}/${cut}-z1/s1.jsonl`)
})

test('a cut folder name no transcript is under yet gives no path to keep', async () => {
  const long = `/w/${'a'.repeat(240)}`
  const cut = `-w-${'a'.repeat(197)}`
  const { probe } = probeOf({ folders: [`${cut}-k3j9`], cwd: long })
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', long)).toBeUndefined()
})

test('a session whose directories cannot be read is looked for under the one it started in', async () => {
  const { probe } = probeOf({ files: [`${PROJECTS}/-w-app/s1.jsonl`] })
  probe.dirs = () => Promise.reject(new Error('no session here'))
  expect(await findTranscript(probe, CONFIG_ROOT, 's1', '/w/app')).toBe(`${PROJECTS}/-w-app/s1.jsonl`)
})

test('a plugin not installed from a marketplace looks for no transcript', async () => {
  const { probe, probes } = probeOf({ files: [`${PROJECTS}/-w-app/s1.jsonl`] })
  expect(await findTranscript(probe, '/w/src/prompt-rail/plugins/prompt-rail', 's1', '/w/app')).toBeUndefined()
  expect(probes).toEqual([])
})

// A session whose classic hooks are passed over: the store's remembered path
// stands in for the one found where the engine files it, which a test's
// plugin root (not under a config folder) cannot find.
const unclassicWorld = (on: any, initial: Record<string, unknown> = { 'transcript:s1': { path: '/t/s1.jsonl', at: 1 } }) => {
  const disk = beneath()
  world(on, initial, disk.transcript, disk)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('prompt.submit', ($: any, e: any) => ({ text: e.text }))
  on('session.end', ($: any, e: any) => ({ sessionId: e.sessionId }))
  mock.clock(on)
  return disk
}
const startSession = ($: any) => $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
const STORED = ['first stored prompt', '<div> why does this overflow?', 'continue', 'continue']
const endTurn = ($: any, turnId: string) => $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId, reason: 'answer' })

test('a transcript not written yet when the session starts is read once a turn starts', async ($, on) => {
  const disk = unclassicWorld(on)
  disk.isMissing = true
  await startSession($)
  expect(await railLabels($)).toEqual([])
  disk.isMissing = false
  await $.turn.start({ text: 'continue', turnId: 't1' })
  expect(await railLabels($)).toEqual(STORED)
})

test('a turn that ends reads the transcript again without the classic Stop hook', async ($, on) => {
  const disk = unclassicWorld(on)
  await startSession($)
  await $.turn.start({ text: 'one more', turnId: 't1' })
  disk.transcript = `${TRANSCRIPT}\n${JSON.stringify({ parentUuid: 'u4', type: 'user', uuid: 'u5', message: { role: 'user', content: 'one more' } })}`
  disk.mtimeMs = 2
  await endTurn($, 't1')
  expect(await railLabels($)).toEqual([...STORED, 'one more'])
})

test('a /clear the classic hooks did not tell of starts the list over', async ($, on) => {
  const disk = unclassicWorld(on)
  await startSession($)
  expect(await railLabels($)).toEqual(STORED)
  disk.sessionId = 's2'
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  expect(await railLabels($)).toEqual([])
  await submit($, 'a fresh start')
  await drawRow($, 'placeholder', 'a fresh start')
  await $.turn.start({ text: 'a fresh start', turnId: 't1' })
  await drawRow($, 'n1', 'a fresh start')
  expect(await railLabels($)).toEqual(['a fresh start'])
})

test('a session id that changed under the rail starts the list over at the next turn', async ($, on) => {
  const disk = unclassicWorld(on)
  await startSession($)
  disk.sessionId = 's2'
  await $.turn.start({ text: 'elsewhere', turnId: 't1' })
  expect(await railLabels($)).toEqual([])
})

test('a session whose transcript cannot be found says so once, and lists prompts as they are drawn', async ($, on) => {
  const disk = unclassicWorld(on, {})
  await startSession($)
  await $.turn.start({ text: 'first', turnId: 't1' })
  await drawRow($, 'n1', 'first')
  await endTurn($, 't1')
  await $.turn.start({ text: 'second', turnId: 't2' })
  await drawRow($, 'n2', 'second')
  expect(await railLabels($)).toEqual(['first', 'second'])
  expect(disk.toasts.filter(text => text.includes('transcript'))).toEqual(["this session's transcript could not be found; prompts are listed as they are drawn"])
})

test('a transcript the classic hooks name is not doubted, and nothing is said', async ($, on) => {
  const disk = unclassicWorld(on, {})
  await startSession($)
  await $.classic.SessionStart({ source: 'startup', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.turn.start({ text: 'continue', turnId: 't1' })
  expect(await railLabels($)).toEqual(STORED)
  expect(disk.toasts).toEqual([])
})

test('prompts are listed in transcript order, wrappers left out, repeats kept', async ($, on) => {
  world(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['first stored prompt', '<div> why does this overflow?', 'continue', 'continue'])
})

// A prompt sent while an artifact is open in the viewer: the engine stores the
// viewer's state ahead of the typed text.
const VIEWED = '<artifact-view-context artifact="bb04">\n{"context":{"mode":"edit","slideId":"s38"}}\n</artifact-view-context>\n\nswap the image'

test('the artifact view context ahead of a stored prompt is left out of its text', async ($, on) => {
  world(on, {}, jsonl([{ type: 'user', uuid: 'v1', message: { role: 'user', content: VIEWED } }]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['swap the image'])
})

test('the artifact view context ahead of a drawn prompt is left out of its text', async ($, on) => {
  world(on, {}, jsonl([]))
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'v1', props: prompt(VIEWED, null) })
  expect(await railLabels($)).toEqual(['swap the image'])
})

test('a typed artifact view context tag is kept, since it is not the viewer\'s state', async ($, on) => {
  world(on, {}, jsonl([]))
  const typed = '<artifact-view-context artifact="demo">example</artifact-view-context> explain this'
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'v1', props: prompt(typed, null) })
  const labels = await railLabels($)
  expect(labels.length).toBe(1)
  expect(labels[0]).toMatch(/^<artifact-view-context artifact="de/)
})

test('a repeated prompt gets its own entry; the provisional row is not listed', async ($, on) => {
  world(on)
  const draw = async (requestId: string, text: string) => {
    const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId, props: prompt(text, null) })
    await row.unmount()
  }
  await draw('placeholder', 'continue')
  await draw('x1', 'continue')
  await draw('placeholder', 'continue')
  await draw('x2', 'continue')
  expect(await railLabels($)).toEqual(['continue', 'continue'])
})

// A message the engine splits into rows is drawn under ids derived from its
// stored uuid: the first four groups, then the row's index (seen in 2.1.283).
const SPLIT_IDS = {
  first: 'dae2bfb1-3f75-4882-a3e4-6f43dc45b51c',
  firstRow: 'dae2bfb1-3f75-4882-a3e4-000000000000',
  reply: 'e59aaf08-414b-4bb2-9945-895150ed76c7',
  replyRow: 'e59aaf08-414b-4bb2-9945-000000000001',
  second: '35939e29-64ae-48ff-bc1d-432a998b2414',
}
const SPLIT = jsonl([
  { type: 'user', uuid: SPLIT_IDS.first, message: { role: 'user', content: 'first' } },
  { type: 'assistant', uuid: SPLIT_IDS.reply, message: { role: 'assistant', content: [{ type: 'text', text: 'reply' }] } },
  { type: 'user', uuid: SPLIT_IDS.second, message: { role: 'user', content: 'second' } },
])
const drawSplit = ($: any, component: 'UserMessage' | 'AssistantMessage', requestId: string, onScreen: { first: number; last: number; of: number } | null) =>
  $.ui.mount({
    plugin: 'prompt-rail',
    surface: 'terminal',
    component,
    requestId,
    props: component === 'UserMessage' ? prompt('first', onScreen) : { text: 'reply', isFirstOfReply: true, onScreen },
  })

test('a prompt drawn under an id derived from its stored uuid is listed once, drawn first', async ($, on) => {
  world(on, {}, SPLIT)
  await drawSplit($, 'UserMessage', SPLIT_IDS.firstRow, null)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['first', 'second'])
})

test('a prompt drawn under an id derived from its stored uuid is listed once, read first', async ($, on) => {
  world(on, {}, SPLIT)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await drawSplit($, 'UserMessage', SPLIT_IDS.firstRow, null)
  expect(await railLabels($)).toEqual(['first', 'second'])
})

test('a prompt row on screen under a derived id places the reader under that prompt', async ($, on) => {
  world(on, {}, SPLIT)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await drawSplit($, 'UserMessage', SPLIT_IDS.firstRow, { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['┃', '│'])
})

test('a reply row on screen under a derived id places the reader under its prompt', async ($, on) => {
  world(on, {}, SPLIT)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await drawSplit($, 'AssistantMessage', SPLIT_IDS.replyRow, { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['┃', '│'])
})

test('a jump to a stored prompt scrolls to the id its row was drawn under', () => {
  const drawn = new Map([[rowKey(SPLIT_IDS.firstRow), SPLIT_IDS.firstRow]])
  expect(drawnRow(drawn, SPLIT_IDS.first)).toBe(SPLIT_IDS.firstRow)
  // A prompt not drawn yet is looked for under its own id.
  expect(drawnRow(drawn, SPLIT_IDS.second)).toBe(SPLIT_IDS.second)
  expect(drawnRow(drawn, 'u1')).toBe('u1')
})

// How the engine draws a prompt that does not go straight into a turn, as
// seen in 2.1.283 (tmux and Herdr alike):
// - queued while a turn runs and sent once it ends: two rows it never
//   stores, around prompt.submit, then the provisional row and the stored one;
// - delivered into the running turn: the same two rows, then the row of the
//   queued_command attachment the transcript stores, with no provisional row;
// - sent from Remote Control, even at rest: session.receive, one row it never
//   stores, the provisional row, prompt.submit, then the stored row.
const drawRow = async ($: any, requestId: string, text: string, onScreen: { first: number; last: number; of: number } | null = null) => {
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId, props: prompt(text, onScreen) })
  await row.unmount()
}
const submit = ($: any, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
const sendQueued = async ($: any, text: string, ids: [string, string, string]) => {
  await drawRow($, ids[0], text)
  await submit($, text)
  await drawRow($, ids[1], text)
  await drawRow($, 'placeholder', text)
  await drawRow($, ids[2], text)
}
// The world plus the engine's own answers to the events these tests raise.
const queueWorld = (on: any, transcript = jsonl([])) => {
  const disk = beneath(transcript)
  world(on, {}, transcript, disk)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('prompt.submit', ($: any, e: any) => ({ text: e.text }))
  on('session.receive', ($: any, e: any) => ({ text: e.text }))
  return disk
}
const sendFirst = async ($: any, text: string, id: string) => {
  await submit($, text)
  await drawRow($, 'placeholder', text)
  await $.turn.start({ text, turnId: `t-${id}` })
  await drawRow($, id, text)
}

test('a prompt queued while a turn runs is listed once', async ($, on) => {
  queueWorld(on)
  await sendFirst($, 'first', 's1')
  await sendQueued($, 'queued', ['q1', 'q2', 's2'])
  expect(await railLabels($)).toEqual(['first', 'queued'])
})

test('a queued prompt is listed once as soon as it is sent', async ($, on) => {
  queueWorld(on)
  await sendFirst($, 'first', 's1')
  await drawRow($, 'q1', 'queued')
  await submit($, 'queued')
  await drawRow($, 'q2', 'queued')
  expect(await railLabels($)).toEqual(['first', 'queued'])
})

test('queue rows drawn just before the notification make one entry', async ($, on) => {
  queueWorld(on)
  await sendFirst($, 'first', 's1')
  await drawRow($, 'q1', 'queued')
  await drawRow($, 'q2', 'queued')
  await submit($, 'queued')
  expect(await railLabels($)).toEqual(['first', 'queued'])
})

test('a prompt queued behind the same text keeps both entries', async ($, on) => {
  queueWorld(on)
  await sendFirst($, 'continue', 's1')
  await sendQueued($, 'continue', ['q1', 'q2', 's2'])
  expect(await railLabels($)).toEqual(['continue', 'continue'])
})

test('a prompt drawn at rest is kept when a queued prompt has the same text', async ($, on) => {
  // As on a resume whose transcript cannot be read: the rows are drawn only.
  queueWorld(on)
  await drawRow($, 'old', 'continue')
  await sendFirst($, 'go on', 's1')
  await sendQueued($, 'continue', ['q1', 'q2', 's2'])
  expect(await railLabels($)).toEqual(['continue', 'go on', 'continue'])
})

test('a row drawn well before a prompt with its text is sent stays its own entry', async ($, on) => {
  queueWorld(on)
  await drawRow($, 'old', 'continue')
  await new Promise(resolve => setTimeout(resolve, 300))
  await sendFirst($, 'continue', 's1')
  expect(await railLabels($)).toEqual(['continue', 'continue'])
})

test('a prompt whose turn starts with no provisional row is not taken for a queued one', async ($, on) => {
  // The session's first prompt: its turn starts, then its stored row is drawn.
  queueWorld(on)
  await $.turn.start({ text: 'first', turnId: 't1' })
  await drawRow($, 's1', 'first')
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  await sendFirst($, 'first', 's2')
  expect(await railLabels($)).toEqual(['first', 'first'])
})

test('a sent prompt the transcript listed first still ends its provisional row', async ($, on) => {
  // The turn's start read the file before the stored row was drawn.
  queueWorld(on, jsonl([{ type: 'user', uuid: 's1', message: { role: 'user', content: 'continue' } }]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await sendFirst($, 'continue', 's1')
  await sendQueued($, 'continue', ['q1', 'q2', 's2'])
  expect(await railLabels($)).toEqual(['continue', 'continue'])
})

test('a prompt sent from Remote Control at rest is listed once', async ($, on) => {
  queueWorld(on)
  await $.session.receive({ text: 'remote one', origin: { kind: 'bridge' } })
  await drawRow($, 'r1', 'remote one')
  await drawRow($, 'placeholder', 'remote one')
  await $.prompt.submit({ text: 'remote one', wait: false, origin: { kind: 'bridge' } })
  await $.turn.start({ text: 'remote one', turnId: 't1' })
  await drawRow($, 's1', 'remote one')
  expect(await railLabels($)).toEqual(['remote one'])
})

test('a prompt delivered into the running turn is listed once and read on its own row', async ($, on) => {
  queueWorld(on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await sendFirst($, 'first', 's1')
  await drawRow($, 'q1', 'mid')
  await submit($, 'mid')
  await drawRow($, 'q2', 'mid')
  // The attachment row is the one left on screen once the turn reads it.
  await drawRow($, 'a1', 'mid', { first: 0, last: 1, of: 2 })
  expect(await railLabels($)).toEqual(['first', 'mid'])
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['│', '┃'])
})

// A prompt delivered into the running turn: its queue rows around the
// notification, then, once a tool call ends, the row of its attachment.
const deliver = async ($: any, text: string, ids: [string, string, string]) => {
  await drawRow($, ids[0], text)
  await submit($, text)
  await drawRow($, ids[1], text)
  await new Promise(resolve => setTimeout(resolve, 300))
  await drawRow($, ids[2], text)
}

test('a turn keeps its details when a prompt with its text is delivered into it', async ($, on) => {
  queueWorld(on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await sendFirst($, 'continue', 's1')
  await deliver($, 'continue', ['q1', 'q2', 'a1'])
  await $.turn.complete({ answer: 'done', durationMs: 12500, isAborted: true, turnId: 't-s1', reason: 'aborted' })
  expect(await railLabels($)).toEqual(['continue', 'continue'])
  await drawRow($, 's1', 'continue', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 continue · 12s · interrupted\s*$/ })).toBeDefined()
})

test('a delivered prompt keeps its bar when the same text is sent after its turn', async ($, on) => {
  // As where the transcript cannot be read: the delivery is known from draws only.
  queueWorld(on)
  await sendFirst($, 'first', 's1')
  await deliver($, 'continue', ['q1', 'q2', 'a1'])
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't-s1', reason: 'answer' })
  await sendFirst($, 'continue', 's2')
  expect(await railLabels($)).toEqual(['first', 'continue', 'continue'])
})

// A prompt delivered into the running turn, stored as a queued_command
// attachment inside the turn the first prompt started.
const DELIVERED = [
  { type: 'user', uuid: 's1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'first' } },
  {
    type: 'assistant',
    uuid: 'b1',
    timestamp: '2026-09-24T00:00:05.000Z',
    message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep 8' } }] },
  },
  { type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '' }] } },
  { type: 'attachment', uuid: 'a1', attachment: { type: 'queued_command', prompt: 'mid' } },
  { type: 'assistant', uuid: 'b2', timestamp: '2026-09-24T00:00:14.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } },
  { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 14000 },
]

test('a prompt delivered into a turn is listed from the transcript, the turn staying with its first prompt', async ($, on) => {
  queueWorld(on, jsonl(DELIVERED))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  expect(await railLabels($)).toEqual(['first', 'mid'])
  await drawRow($, 's1', 'first', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 14s · 1 tool\s*$/ })).toBeDefined()
})

test('a delivered prompt drawn before the transcript is read is listed once after it', async ($, on) => {
  const disk = queueWorld(on, jsonl(DELIVERED.slice(0, 3)))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await drawRow($, 'q1', 'mid')
  await submit($, 'mid')
  await drawRow($, 'q2', 'mid')
  await drawRow($, 'a1', 'mid')
  disk.transcript = jsonl(DELIVERED)
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(await railLabels($)).toEqual(['first', 'mid'])
})

// Messages no person typed, stored as 2.1.310 stores them: each with its
// origin, a peer's meta, and in the words the engine frames it with.
const PEER_TAG = '<cross-session-message from="bridge:session_01" from-name="gpubox" from-mode="prompting">'
const RELAY = '<relay from="coordinator" session="session_02" current-time="2026-10-10T00:52:37Z">\n  <note>start</note>\n</relay>'
const queued = (uuid: string, prompt: string, more: Record<string, unknown> = {}) => ({
  type: 'attachment',
  uuid,
  attachment: { type: 'queued_command', prompt, commandMode: 'prompt', ...more },
})
const ORIGINS = [
  { type: 'user', uuid: 's1', origin: { kind: 'human' }, message: { role: 'user', content: 'first' } },
  { type: 'assistant', uuid: 'b1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } },
  { type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '' }] } },
  queued('a1', `${PEER_TAG}\nREADME pushed\n</cross-session-message>`, { origin: { kind: 'peer', name: 'gpubox' }, isMeta: true }),
  queued('a2', '<agent-message from="a63">\n[Subagent hand-back] done\n</agent-message>', { origin: { kind: 'peer', handback: true }, isMeta: true }),
  queued('a3', RELAY, { origin: { kind: 'task-notification', subkind: 'projects-relay' } }),
  queued('a4', 'Goal set: open the PR', { origin: { kind: 'auto-continuation' } }),
  queued('a5', 'mid', { origin: { kind: 'human' } }),
  { type: 'assistant', uuid: 'b2', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } },
  {
    type: 'user',
    uuid: 'p1',
    isMeta: true,
    origin: { kind: 'peer', name: 'gpubox' },
    message: { role: 'user', content: `Another Claude session sent a message:\n${PEER_TAG}\nnext step\n</cross-session-message>` },
  },
  { type: 'assistant', uuid: 'b3', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  { type: 'user', uuid: 'p2', origin: { kind: 'task-notification', subkind: 'projects-relay' }, message: { role: 'user', content: RELAY } },
  { type: 'assistant', uuid: 'b4', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  { type: 'user', uuid: 'p3', origin: { kind: 'plugin', name: 'vcr-spike', asUser: true }, message: { role: 'user', content: 'Read target.txt' } },
  { type: 'assistant', uuid: 'b5', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  { type: 'user', uuid: 's2', origin: { kind: 'human' }, message: { role: 'user', content: 'last' } },
]

test('messages from other sessions, agents, relays and plugins are left out of the stored prompts', async ($, on) => {
  queueWorld(on, jsonl(ORIGINS))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['first', 'mid', 'last'])
})

// The same messages as builds up to 2.1.304 stored some of them: a user row
// with no origin and no meta, which only the engine's framing tells apart.
const UNSTAMPED = [
  { type: 'user', uuid: 's1', message: { role: 'user', content: 'first' } },
  { type: 'assistant', uuid: 'b1', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  {
    type: 'user',
    uuid: 'p1',
    message: { role: 'user', content: 'Another Claude session sent a message:\n<teammate-message teammate_id="readA04" summary="done 12">\ndone 12\n</teammate-message>' },
  },
  { type: 'assistant', uuid: 'b2', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  queued('a1', `${PEER_TAG}\nREADME pushed\n</cross-session-message>`),
  queued('a2', RELAY),
  { type: 'assistant', uuid: 'b3', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  { type: 'user', uuid: 's2', message: { role: 'user', content: 'quote Another Claude session sent' } },
]

test('messages from other sessions stored with no origin are told apart by their framing', async ($, on) => {
  queueWorld(on, jsonl(UNSTAMPED))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['first', 'quote Another Claude session sent'])
})

test('what the engine reported of a turn goes to the prompt that started it, not one delivered into it', async ($, on) => {
  queueWorld(on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await sendFirst($, 'first', 's1')
  await drawRow($, 'q1', 'mid')
  await submit($, 'mid')
  await drawRow($, 'a1', 'mid')
  await $.turn.complete({ answer: 'done', durationMs: 12500, isAborted: true, turnId: 't-s1', reason: 'aborted' })
  await drawRow($, 's1', 'first', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 12s · interrupted\s*$/ })).toBeDefined()
})

test('a tool row at the top of the viewport places the reader under its prompt', async ($, on) => {
  world(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await $.ui.mount({
    plugin: 'prompt-rail',
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 't1',
    props: { tool_use_id: 't1', tool: 'Bash', input: {}, isRunning: false, isErrored: false, isInterrupted: false, onScreen: { first: 0, last: 1, of: 2 } },
  })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u3', props: prompt('continue', { first: 0, last: 1, of: 2 }) })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first stored prompt$/ })).toBeDefined()
})

test('after /rewind only the live branch is listed', async ($, on) => {
  world(on, {}, FORKED)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['alpha', 'delta'])
})

test('a drawn row from an abandoned branch drops out once the transcript is read', async ($, on) => {
  world(on, {}, FORKED)
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'p2', props: prompt('beta', null) })
  await row.unmount()
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['alpha', 'delta'])
})

test('prompts before a compaction stay listed', async ($, on) => {
  world(on, {}, COMPACTED)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['before compact', 'after compact'])
})

test('prompts before a compaction stay listed when its logical parent was never written', async ($, on) => {
  world(on, {}, COMPACTED_UNWRITTEN_PARENT)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['before compact', 'after compact'])
})

test("while a subagent's transcript is in view the pane holds a note, not the rail", async ($, on) => {
  await drawPrompts($, on)
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: { ...pane('dock', 37), view: { agentId: 'ag1' } } })
  expect(await rail.findAll({ type: 'Button' })).toEqual([])
  expect(await rail.find({ type: 'Text', text: /main conversation/ })).toBeDefined()
})

test("while a subagent's transcript is in view the band stays empty", async ($, on) => {
  await drawPrompts($, on)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, view: { agentId: 'ag1' } } })
  expect(await band.findAll({ type: 'Button' })).toEqual([])
})

// Twelve prompts, the one at `reading` on screen, in a horizontal band ten
// cells wide: eight bars fit between the two elision marks.
const overflowBand = async ($: any, on: any, reading: number) => {
  world(on)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  for (let i = 0; i < 12; i++) {
    const onScreen = i === reading ? { first: 0, last: 1, of: 2 } : null
    await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: `p${i}`, props: prompt(`prompt ${i}`, onScreen) })
  }
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 14 } })
  const lower = (await band.findAll({ type: 'Button' })).map((b: any) => String(b.props.key)).filter((key: string) => /^jump-\d+$/.test(key))
  const marks = (await band.findAll({ type: 'Text' })).map((t: any) => t.text).filter((text: string) => text === '‹' || text === '›')
  return { lower, marks }
}

test('an overflowing horizontal rail keeps the prompt being read near the start', async ($, on) => {
  const { lower, marks } = await overflowBand($, on, 2)
  expect(lower).toEqual(['jump-0', 'jump-1', 'jump-2', 'jump-3', 'jump-4', 'jump-5', 'jump-6', 'jump-7'])
  expect(marks).toEqual(['›'])
})

test('an overflowing horizontal rail centers the prompt being read', async ($, on) => {
  const { lower, marks } = await overflowBand($, on, 6)
  expect(lower).toEqual(['jump-2', 'jump-3', 'jump-4', 'jump-5', 'jump-6', 'jump-7', 'jump-8', 'jump-9'])
  expect(marks).toEqual(['‹', '›'])
})

test('an overflowing horizontal rail keeps the prompt being read near the end', async ($, on) => {
  const { lower, marks } = await overflowBand($, on, 10)
  expect(lower).toEqual(['jump-4', 'jump-5', 'jump-6', 'jump-7', 'jump-8', 'jump-9', 'jump-10', 'jump-11'])
  expect(marks).toEqual(['‹'])
})

// The engine's answer for a row the transcript does not draw (a slash
// command's own row, for one), and one for a move that lost a race. The kit
// does not answer a plugin's scroll to a transcript row, so the press itself
// is checked in a live session; these pin what the plugin makes of an answer.
const NOT_DRAWN = 'nothing drawn under that requestId'
const MOVED = 'the window moved meanwhile'

test('a jump refused because nothing is drawn marks the prompt unreachable', () => {
  const unreachable = new Set<string>()
  expect(noteScroll(unreachable, 'm1', NOT_DRAWN)).toBe(true)
  expect([...unreachable]).toEqual(['m1'])
  // Told again, nothing changes, so nothing is redrawn.
  expect(noteScroll(unreachable, 'm1', NOT_DRAWN)).toBe(false)
})

test('a jump refused for a passing reason leaves the prompt as it was', () => {
  const unreachable = new Set<string>(['m2'])
  expect(noteScroll(unreachable, 'm1', MOVED)).toBe(false)
  expect(noteScroll(unreachable, 'm2', MOVED)).toBe(false)
  expect([...unreachable]).toEqual(['m2'])
})

test('a jump that lands makes the prompt reachable again', () => {
  const unreachable = new Set<string>(['m1'])
  expect(noteScroll(unreachable, 'm1', undefined)).toBe(true)
  expect([...unreachable]).toEqual([])
})

test('an unreachable prompt is drawn with a dotted tick and bar, unless being read', () => {
  expect([tick(false), tick(true), tick(false, true), tick(true, true)]).toEqual(['─', '━', '┄', '━'])
  expect([bar(false), bar(true), bar(false, true), bar(true, true)]).toEqual(['│', '┃', '┆', '┃'])
})

test('an unchanged transcript is not read again when a turn ends', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(disk.reads).toBe(1)
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(disk.reads).toBe(1)
  // A turn that wrote to it is read.
  disk.transcript = `${TRANSCRIPT}\n${JSON.stringify({ type: 'user', uuid: 'u5', parentUuid: 'u4', message: { role: 'user', content: 'fifth' } })}`
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(disk.reads).toBe(2)
  expect(await railLabels($)).toEqual(['first stored prompt', '<div> why does this overflow?', 'continue', 'continue', 'fifth'])
})

test('a turn that changes neither the list nor the prompt being read redraws nothing', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await railLabels($)
  const before = { invalidations: disk.invalidations, railRedraws: disk.railRedraws }
  // Same list, rewritten on disk (a row the index skips was appended).
  disk.transcript = `${TRANSCRIPT}\n${JSON.stringify({ type: 'system', uuid: 's9', parentUuid: 'u4', subtype: 'turn_duration' })}`
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(disk.reads).toBe(2)
  expect(disk.invalidations).toBe(before.invalidations)
  expect(disk.railRedraws).toBe(before.railRedraws)
})

test('a scroll redraws the rail only when the prompt being read changes, and never the transcript', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  const clock = mock.clock(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const shown = { first: 0, last: 1, of: 2 }
  const u1 = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u1', props: prompt('first stored prompt', shown) })
  const u2 = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u2', props: prompt('<div> why does this overflow?', shown) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  const heavy = async () => (await band.findAll({ type: 'Button' })).map((b: any) => b.props.label).indexOf('┃')
  await clock.settle()
  expect(await heavy()).toBe(0)
  const before = { invalidations: disk.invalidations, railRedraws: disk.railRedraws }
  // The lower row leaves the viewport; the topmost one, and so the prompt being read, stays.
  await u2.redraw(prompt('<div> why does this overflow?', null))
  // The rail is drawn again once the reports settle.
  await clock.advance(200)
  expect(disk.railRedraws).toBe(before.railRedraws)
  // Now the top row leaves as the next one enters: the prompt being read moves.
  await u1.redraw(prompt('first stored prompt', null))
  await u2.redraw(prompt('<div> why does this overflow?', shown))
  await clock.advance(200)
  expect(disk.railRedraws).toBe(before.railRedraws + 1)
  expect(await heavy()).toBe(1)
  // Drawing every transcript row again mid-scroll moves the viewport the
  // person is scrolling, right after a jump, a whole turn away.
  expect(disk.invalidations).toBe(before.invalidations)
})

test('/prompt-rail <mode> writes the mode setting and switches at once', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('horizontal')
  expect(disk.panes.at(-1)).toBe('close prompt-rail')
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).length).toBe(4)
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('vertical')
  expect(disk.panes.at(-1)).toBe('open prompt-rail')
  // Below the prompt the terminal's hint line carries the rail: no pane.
  await $.command.run({ command: 'prompt-rail', args: 'below' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('below')
  expect(disk.panes.at(-1)).toBe('close prompt-rail')
})

// A session with no /config row for the plugin's fields (the desktop app's
// SDK sessions) makes $.config.set throw rather than deny.
test('/prompt-rail <mode> still switches when the setting has no /config row', async ($, on) => {
  const toasts: string[] = []
  on('ui.render', { component: 'UserMessage' }, ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })
  // Stand in for the engine's empty band when the plugin passes it on.
  on('ui.render', { component: 'AbovePrompt' }, ($: any, e: any) => $.ui.resolve(e).Box({}))
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('config.set', () => {
    throw new Error('$.config.set: no /config row with key prompt-rail.mode ($.config.list names them)')
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({}))
  on('ui.toast', ($: any, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm1', props: prompt('first prompt', { first: 0, last: 1, of: 2 }) })
  const answer = await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  expect(answer).toBeDefined()
  // The mode applies to this session even though it could not be kept.
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).length).toBe(1)
  expect(toasts.at(-1)).toMatch(/not saved/)
})

// A module reloaded mid-session starts again from the setting; a mode the
// setting could not keep is kept for the session under its id instead.
test('a mode kept for the session only survives a reload of the module', async ($, on) => {
  const disk = beneath()
  world(on, { 'session-mode:s1': 'off' }, TRANSCRIPT, disk)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.panes).toEqual(['close prompt-rail'])
})

test('a mode the setting cannot keep is kept for the session', async ($, on) => {
  const store = new Map<string, unknown>()
  on('store.get', ($: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', ($: any, e: any) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.delete', () => ({ value: undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('config.set', () => {
    throw new Error('$.config.set: no /config row with key prompt-rail.mode')
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  await $.command.run({ command: 'prompt-rail', args: 'off' })
  expect(store.get('session-mode:s1')).toBe('off')
})

test('the mode no longer lives in the store: an earlier version\'s moves to the setting', async ($, on) => {
  const disk = beneath()
  const store = world(on, { mode: 'vertical' }, TRANSCRIPT, disk)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.settings.get('prompt-rail.mode')).toBe('vertical')
  expect(store.has('mode')).toBe(false)
  expect(disk.panes).toEqual(['open prompt-rail'])
})

test('a session starts in the mode the setting holds, horizontal by default', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.settings.size).toBe(0)
  // The band carries the rail on the terminal, at any width: no pane opens.
  expect(disk.panes).toEqual(['close prompt-rail'])
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await band.findAll({ type: 'Button' })).length).toBeGreaterThan(0)
})

test('/prompt-rail off hides the rail until a mode turns it back on', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail', args: 'off' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('off')
  expect(disk.panes.at(-1)).toBe('close prompt-rail')
  // No pane and no band.
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.findAll({ type: 'Button' })).toEqual([])
  // Bare /prompt-rail says how to turn it on instead of opening anything.
  const panes = disk.panes.length
  await $.command.run({ command: 'prompt-rail', args: '' })
  expect(disk.panes.length).toBe(panes)
  expect(disk.toasts.at(-1)).toMatch(/off/)
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('horizontal')
  await band.unmount()
  const onBand = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await onBand.findAll({ type: 'Button' })).length).toBeGreaterThan(0)
})

// One bare command behind a key: off ↔ the mode last on, so the person never
// types a mode to bring the rail back.
test('/prompt-rail-toggle hides the rail and brings back the mode last on', async ($, on) => {
  const disk = beneath()
  const store = world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  // Registered bare, so a keybinding can name it (`command:prompt-rail-toggle`).
  expect(disk.commands.map(command => command.name)).toContain('prompt-rail-toggle')
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('off')
  expect(disk.panes.at(-1)).toBe('close prompt-rail')
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('vertical')
  expect(disk.panes.at(-1)).toBe('open prompt-rail')
  expect(store.get('last-on')).toBe('vertical')
})

test('/prompt-rail-toggle from a mode goes off, and from off with nothing remembered comes back horizontal', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  // The default mode is horizontal: the toggle takes it off.
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('off')
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.findAll({ type: 'Button' })).toEqual([])
  // Nothing but horizontal was ever on, so it is what comes back.
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('horizontal')
  await band.unmount()
  const onBand = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect((await onBand.findAll({ type: 'Button' })).length).toBeGreaterThan(0)
})

// A mode this module never wrote (one set in /config, or kept from before the
// toggle existed) is still the one the toggle brings back.
test('/prompt-rail-toggle brings back a mode it did not write itself', async ($, on) => {
  const disk = beneath()
  world(on, { 'session-mode:s1': 'vertical' }, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('off')
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('vertical')
})

test('/prompt-rail-toggle ignores a remembered mode that is not one to come back to', async ($, on) => {
  const disk = beneath()
  world(on, { 'session-mode:s1': 'off', 'last-on': 'sideways' }, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail-toggle' })
  expect(disk.settings.get('prompt-rail.mode')).toBe('horizontal')
})

// The kit loads the module with its default options, so the session starts
// again after the command, as a module reloaded with the setting off does.
test('a session starts with no rail while the setting is off', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'off' })
  disk.panes.length = 0
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.panes).toEqual(['close prompt-rail'])
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.findAll({ type: 'Button' })).toEqual([])
})

test('the next and previous prompts step over ones that cannot be scrolled to', () => {
  const none = () => false
  expect([stepFrom(1, 4, 1, none), stepFrom(1, 4, -1, none)]).toEqual([2, 0])
  // At either end there is nowhere to go.
  expect([stepFrom(3, 4, 1, none), stepFrom(0, 4, -1, none)]).toEqual([-1, -1])
  // Unknown where the reader is: the first or the last prompt.
  expect([stepFrom(-1, 4, 1, none), stepFrom(-1, 4, -1, none)]).toEqual([0, 3])
  const second = (i: number) => i === 2
  expect([stepFrom(1, 4, 1, second), stepFrom(3, 4, -1, second)]).toEqual([3, 1])
  expect(stepFrom(-1, 0, 1, none)).toBe(-1)
})

test('/prompt-rail runs mid-turn and takes next and prev', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.commands).toEqual([
    expect.objectContaining({ name: 'prompt-rail', immediate: true, argumentHint: '[off|vertical|horizontal|below|next|prev|first|last|<n>|find <words>]' }),
    // Argument-free, for a keybinding to name.
    expect.objectContaining({ name: 'prompt-rail-next', immediate: true }),
    expect.objectContaining({ name: 'prompt-rail-prev', immediate: true }),
    expect.objectContaining({ name: 'prompt-rail-toggle', immediate: true }),
  ])
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'next' })
  await $.command.run({ command: 'prompt-rail', args: 'prev' })
  // Neither is taken for a bad argument, and neither changes the mode.
  expect(disk.toasts.filter(text => text.includes('/prompt-rail ['))).toEqual([])
  expect(disk.settings.size).toBe(0)
})

test('a focused pane draws the same rows as an unfocused one, with no hotkeys', async ($, on) => {
  world(on)
  for (let i = 0; i < 10; i++) {
    const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: `p${i}`, props: prompt(`a long prompt number ${i} that would not fit`, null) })
    await row.unmount()
  }
  // A click focuses the pane as ctrl+x tab does, so a row that changed with the
  // focus would shift under the pointer that just pressed it.
  const rows = async (surface: 'terminal' | 'desktop', placement: 'dock' | 'inline', bodyColumns: number, isFocused: boolean) => {
    const site = await $.ui.mount({ plugin: 'prompt-rail', surface, component: 'Pane', requestId: 'prompt-rail', props: { ...pane(placement, bodyColumns), isFocused } })
    const drawn = (await site.findAll({ type: 'Button' })).map((b: any) => ({ label: b.props.label, hotkey: b.props.hotkey }))
    await site.unmount()
    return drawn
  }
  for (const [surface, placement, bodyColumns] of [['terminal', 'dock', 30], ['terminal', 'dock', 4], ['desktop', 'inline', 40]] as const) {
    const focused = await rows(surface, placement, bodyColumns, true)
    expect(focused.map(row => row.hotkey)).toEqual(Array(10).fill(undefined))
    expect(focused).toEqual(await rows(surface, placement, bodyColumns, false))
  }
})

// Two turns: the first edits files and records its duration, the second only
// replies, so its duration comes from the rows' timestamps.
const TURNS = jsonl([
  { type: 'user', uuid: 'u1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'first' } },
  {
    type: 'assistant',
    uuid: 'a1',
    timestamp: '2026-09-24T00:00:10.000Z',
    message: {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: '/w/src/app.ts', old_string: 'a', new_string: 'b' } },
        { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } },
      ],
    },
  },
  { type: 'user', uuid: 'r1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
  {
    type: 'assistant',
    uuid: 'a2',
    timestamp: '2026-09-24T00:01:00.000Z',
    message: {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 't3', name: 'Write', input: { file_path: '/w/README.md', content: '' } },
        { type: 'tool_use', id: 't4', name: 'Edit', input: { file_path: '/w/src/app.ts', old_string: 'b', new_string: 'c' } },
      ],
    },
  },
  { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 83000, timestamp: '2026-09-24T00:01:23.000Z' },
  { type: 'user', uuid: 'u2', timestamp: '2026-09-24T00:02:00.000Z', message: { role: 'user', content: 'second' } },
  { type: 'assistant', uuid: 'a3', timestamp: '2026-09-24T00:02:07.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } },
])

test('a turn is summed up as its duration, tool calls and edited files', () => {
  expect(turnLine({ durationMs: 83000, tools: 4, files: ['app.ts', 'README.md'] })).toBe('1m 23s · 4 tools · app.ts, README.md')
  expect(turnLine({ durationMs: 7000, tools: 1, files: [] })).toBe('7s · 1 tool')
  expect(turnLine({ durationMs: 3_720_000, tools: 0, files: [] })).toBe('1h 2m')
  expect(turnLine({ tools: 0, files: [] })).toBe('')
  expect(turnLine({ durationMs: 500, tools: 5, files: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'] })).toBe('0s · 5 tools · a.ts, b.ts, c.ts +2')
})

test('the hover card in the horizontal rail carries the turn\'s details', async ($, on) => {
  world(on, {}, TURNS)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 1m 23s · 4 tools · app\.ts, README\.md\s*$/ })).toBeDefined()
  // No turn_duration row: the time from the prompt to the turn's last row.
  expect(await band.find({ type: 'Text', text: /^#2 second · 7s\s*$/ })).toBeDefined()
})

test('a narrow band keeps room for the details by cutting the prompt first', async ($, on) => {
  world(on, {}, jsonl([
    { type: 'user', uuid: 'u1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'a prompt far too long to fit in a narrow band beside its details' } },
    { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 9000 },
  ]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 40 } })
  // Thirty-six cells: `#1 `, the text cut to 28, then ` · 9s`.
  const card = await band.find({ type: 'Text', text: /^#1 a prompt far too long to fi… · 9s\s*$/ })
  expect(card).toBeDefined()
  expect(String(card?.text).trimEnd().length).toBeLessThanOrEqual(36)
})

test('the hover card of a narrow vertical rail carries the turn\'s details', async ($, on) => {
  world(on, {}, TURNS)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 4) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^first · 1m 23s · 4 tools · app\.ts, README\.md$/ })).toBeDefined()
})

test('a turn that ends redraws the rail, so its card carries the new details', async ($, on) => {
  const first = { type: 'user', uuid: 'u1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'first' } }
  const disk = beneath(jsonl([first]))
  world(on, {}, disk.transcript, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await railLabels($)
  const before = { invalidations: disk.invalidations, railRedraws: disk.railRedraws }
  disk.transcript = jsonl([first, { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 4000 }])
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(disk.railRedraws).toBe(before.railRedraws + 1)
  expect(disk.invalidations).toBe(before.invalidations)
})

test('nothing the rail learns draws the transcript rows again', async ($, on) => {
  // Every row the module hooks would be drawn again, and rows drawn again
  // while the person scrolls just after a jump move the viewport a turn away.
  const first = { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first' } }
  const disk = beneath(jsonl([first]))
  world(on, {}, disk.transcript, disk)
  const clock = mock.clock(on)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('ui.scroll', () => ({ value: { deny: NOT_DRAWN } }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // A new prompt is drawn, its turn runs and ends, and the transcript has it.
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u2', props: prompt('second', null) })
  await $.turn.start({ text: 'second', turnId: 't1' })
  await $.turn.complete({ answer: 'done', durationMs: 3000, isAborted: false, turnId: 't1', reason: 'answer' })
  disk.transcript = jsonl([first, { type: 'user', uuid: 'u2', message: { role: 'user', content: 'second' } }])
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  // The pane narrows, and a jump is refused for want of a drawn row.
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 40) })
  await rail.redraw(pane('dock', 4))
  await rail.press({ key: 'jump-0' })
  await clock.settle()
  expect(disk.railRedraws).toBeGreaterThan(0)
  expect(disk.invalidations).toBe(0)
})

test('a turn that just ended shows the duration the engine reported before the transcript has it', async ($, on) => {
  // At the Stop hook the transcript holds neither the turn_duration row nor
  // the turn's last reply: the rows' timestamps alone would say 7s.
  world(on, {}, TURNS)
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  // A subagent's turn is not the prompt's.
  await $.turn.complete({ answer: '', durationMs: 99000, isAborted: false, turnId: 'sub', agentId: 'ag1', reason: 'answer' })
  await $.turn.complete({ answer: 'done', durationMs: 12500, isAborted: false, turnId: 'main', reason: 'answer' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#2 second · 12s\s*$/ })).toBeDefined()
  // The turn_duration row the transcript records wins where it has one.
  expect(await band.find({ type: 'Text', text: /^#1 first · 1m 23s · 4 tools · app\.ts, README\.md\s*$/ })).toBeDefined()
})

test('what the engine reported of a turn stays with its prompt once the stored row replaces a derived one', async ($, on) => {
  const disk = beneath(jsonl([]))
  world(on, {}, disk.transcript, disk)
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await drawSplit($, 'UserMessage', SPLIT_IDS.firstRow, null)
  await $.turn.complete({ answer: 'done', durationMs: 12500, isAborted: true, turnId: 'main', reason: 'aborted' })
  disk.transcript = jsonl([{ type: 'user', uuid: SPLIT_IDS.first, message: { role: 'user', content: 'first' } }])
  disk.mtimeMs = 2
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 12s · interrupted\s*$/ })).toBeDefined()
})

test('next and prev wait while a subagent transcript is in view', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  const sub = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: { ...pane('dock', 40), view: { agentId: 'ag1' } } })
  await $.command.run({ command: 'prompt-rail', args: 'next' })
  // No jump is tried there, so no refusal can dot a main-conversation prompt.
  // The engine names the plugin ahead of each toast.
  expect(disk.toasts).toEqual(['jumps move through the main conversation; switch back to it first'])
  await sub.unmount()
  expect((await railLabels($)).length).toBe(4)
  const main = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await main.unmount()
  await $.command.run({ command: 'prompt-rail', args: 'prev' })
  expect(disk.toasts.filter(text => text.includes('switch back'))).toHaveLength(1)
})

test('a view that cannot scroll the transcript is said once, in plain words, and dots no prompt', () => {
  // The engine's refusal where no transcript viewport is bound, as in the desktop app.
  const UNSCROLLABLE = 'transcript not scrollable here'
  expect(jumpNotice(UNSCROLLABLE, false)).toMatch(/^jumps cannot land here/)
  expect(jumpNotice(UNSCROLLABLE, true)).toBeUndefined()
  // Any other refusal is passed on as the engine words it, every time.
  expect(jumpNotice(NOT_DRAWN, true)).toBe(NOT_DRAWN)
  // It says nothing of whether the prompt's row is drawn.
  expect(noteScroll(new Set<string>(), 'm1', UNSCROLLABLE)).toBe(false)
})

test('files that share a name are told apart by their folder', async ($, on) => {
  expect(turnLine({ tools: 2, files: ['/p/web/index.ts', '/p/api/index.ts', '/p/README.md'] })).toBe('2 tools · web/index.ts, api/index.ts, README.md')
  world(on, {}, jsonl([
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first' } },
    {
      type: 'assistant',
      uuid: 'a1',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: '/p/web/index.ts' } },
          { type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: '/p/api/index.ts' } },
          { type: 'tool_use', id: 't3', name: 'Edit', input: { file_path: '/p/api/index.ts' } },
        ],
      },
    },
  ]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first · 3 tools · web\/index\.ts, api\/index\.ts\s*$/ })).toBeDefined()
})

test('a turn line too long for its room names fewer files and keeps the count', () => {
  const turn = { durationMs: 9000, tools: 3, files: ['/w/alpha.ts', '/w/beta.ts', '/w/gamma.ts'] }
  expect(turnLine(turn)).toBe('9s · 3 tools · alpha.ts, beta.ts, gamma.ts')
  expect(turnLine(turn, 26)).toBe('9s · 3 tools · alpha.ts +2')
  expect(turnLine(turn, 25)).toBe('9s · 3 tools · 3 files')
})

test('a long turn summary keeps its end in the card', async ($, on) => {
  world(on, {}, jsonl([
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'a prompt that is long enough to be cut in the card' } },
    {
      type: 'assistant',
      uuid: 'a1',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: '/w/a-long-file-name.ts' } },
          { type: 'tool_use', id: 't2', name: 'Write', input: { file_path: '/w/another-long-name.ts' } },
        ],
      },
    },
    { type: 'system', uuid: 'd1', subtype: 'turn_duration', durationMs: 9000 },
  ]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, bodyColumns: 50 } })
  // Forty-six cells: the file count stays whole at the end.
  const card = await band.find({ type: 'Text', text: /· 9s · 2 tools · 2 files\s*$/ })
  expect(card).toBeDefined()
  expect(String(card?.text).trimEnd().length).toBeLessThanOrEqual(46)
})

test('slash-command rows and interruption notices are not listed as prompts', async ($, on) => {
  world(on, {}, jsonl([
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first' } },
    { type: 'user', uuid: 'i1', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
    { type: 'user', uuid: 'c1', message: { role: 'user', content: '/compact' } },
    { type: 'user', uuid: 'u2', message: { role: 'user', content: 'second' } },
    { type: 'user', uuid: 'i2', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } },
  ]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  expect(await railLabels($)).toEqual(['first', 'second'])
})

// Three turns: interrupted, ended by an API error, and one that edited a file.
const OUTCOMES = jsonl([
  { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first' } },
  { type: 'assistant', uuid: 'a1', message: { role: 'assistant', content: [{ type: 'text', text: 'partial' }] } },
  { type: 'user', uuid: 'i1', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
  { type: 'user', uuid: 'u2', message: { role: 'user', content: 'second' } },
  { type: 'assistant', uuid: 'a2', isApiErrorMessage: true, message: { role: 'assistant', content: [{ type: 'text', text: 'API Error' }] } },
  { type: 'user', uuid: 'u3', message: { role: 'user', content: 'third' } },
  { type: 'assistant', uuid: 'a3', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: '/w/a.ts' } }] } },
  { type: 'user', uuid: 'u4', message: { role: 'user', content: 'fourth' } },
])

// The turn details each hidden card of a narrow vertical rail carries.
const cardDetails = async ($: any) => {
  const site = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 4) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  const details = (await band.findAll({ type: 'Text' })).map((t: any) => String(t.text)).filter((text: string) => !/^#\d+ $/.test(text))
  await band.unmount()
  await site.unmount()
  return details
}

test('a turn is summed up with how it ended', () => {
  expect(turnLine({ durationMs: 7000, tools: 1, files: [], outcome: 'interrupted' })).toBe('7s · interrupted · 1 tool')
  expect(turnLine({ tools: 0, files: [], outcome: 'error' })).toBe('API error')
  expect(turnLine({ tools: 2, files: [], outcome: 'running' })).toBe('running · 2 tools')
})

test('no rail draws a colored mark; how a turn went is left to its card', async ($, on) => {
  world(on, {}, OUTCOMES)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  for (const [surface, placement] of [['terminal', 'dock'], ['desktop', 'inline']] as const) {
    const site = await $.ui.mount({ plugin: 'prompt-rail', surface, component: 'Pane', requestId: 'prompt-rail', props: pane(placement, 40) })
    // The dock's card at the top holds text, but no mark or color of its own.
    const texts = await site.findAll({ type: 'Text' })
    expect(texts.filter((t: any) => t.props?.color !== undefined || ['×', '•'].includes(String(t.text).trim()))).toEqual([])
    await site.unmount()
  }
  expect(await cardDetails($)).toEqual(['first · interrupted', 'second · API error', 'third · 1 tool · a.ts', 'fourth'])
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  const texts = await band.findAll({ type: 'Text' })
  expect(texts.filter((t: any) => t.props.color !== undefined || ['×', '•'].includes(t.text))).toEqual([])
  await band.unmount()
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  expect(await railLabels($)).toEqual(['first', 'second', 'third', 'fourth'])
})

test('the running turn\'s card says so until it ends, then how it ended', async ($, on) => {
  world(on, {}, '')
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  await $.classic.SessionStart({ source: 'startup', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // The prompt's row is stored and drawn, then its turn starts.
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u1', props: prompt('first', null) })
  await row.unmount()
  await $.turn.start({ text: 'first', turnId: 't1' })
  expect(await cardDetails($)).toEqual(['first · running'])
  await $.turn.complete({ answer: '', durationMs: 3000, isAborted: true, turnId: 't1', reason: 'aborted' })
  expect(await cardDetails($)).toEqual(['first · 3s · interrupted'])
})

// The status line belongs to the person: the rail pins nothing there, even
// where neither the pane nor the band shows it.
test('the rail never pins a status line', async ($, on) => {
  const disk = { ...beneath(), placed: false }
  world(on, {}, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u3', props: prompt('continue', { first: 0, last: 1, of: 2 }) })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  await $.classic.Stop({ session_id: 's1', transcript_path: '/t/s1.jsonl', stop_hook_active: false })
  expect(disk.status).toEqual([])
})

test('a reply the transcript read has not seen yet counts as the newest prompt\'s', async ($, on) => {
  world(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  // The Stop hook read the file before the turn's last reply was written, so
  // the index does not know this row; only the newest turn can own it.
  await $.ui.mount({
    plugin: 'prompt-rail',
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'late-reply',
    props: { text: 'done', onScreen: { first: 0, last: 1, of: 2 } },
  })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#4 continue$/ })).toBeDefined()
})

test('a prompt still drawn under its provisional id places no one', async ($, on) => {
  world(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u1', props: prompt('first stored prompt', { first: 0, last: 1, of: 2 }) })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'placeholder', props: prompt('fifth', { first: 0, last: 1, of: 2 }) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#1 first stored prompt$/ })).toBeDefined()
})

test('a new prompt\'s turn runs under that prompt, not the one before it', async ($, on) => {
  world(on, {}, jsonl([{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'first' } }]))
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // The turn for "second" starts before its row is stored under its uuid.
  await $.turn.start({ text: 'second', turnId: 't2' })
  expect(await cardDetails($)).toEqual(['first'])
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u2', props: prompt('second', null) })
  await row.unmount()
  expect(await cardDetails($)).toEqual(['first', 'second · running'])
  await $.turn.complete({ answer: 'ok', durationMs: 1000, isAborted: false, turnId: 't2', reason: 'answer' })
  // A continuation (no typed text) runs under the newest prompt at once.
  await $.turn.start({ text: '', turnId: 't3' })
  expect(await cardDetails($)).toEqual(['first', 'second · 1s · running'])
})

test('a repeated prompt\'s turn does not run under the earlier one with the same text', async ($, on) => {
  world(on)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // The transcript ends in "continue"; the person sends "continue" again.
  await $.turn.start({ text: 'continue', turnId: 't5' })
  const isRunning = async () => (await cardDetails($)).map((details: string) => details.endsWith('running'))
  expect(await isRunning()).toEqual([false, false, false, false])
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u5', props: prompt('continue', null) })
  await row.unmount()
  expect(await isRunning()).toEqual([false, false, false, false, true])
})

test('a late reply of the turn before stays with its prompt once a new one is sent', async ($, on) => {
  const disk = beneath()
  world(on, {}, TRANSCRIPT, disk)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  // The last reply of u4's turn was stored after the Stop hook read the file.
  disk.transcript = `${TRANSCRIPT}\n${JSON.stringify({ type: 'assistant', uuid: 'late', parentUuid: 'u4', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } })}`
  disk.mtimeMs = 2
  await $.turn.start({ text: 'fifth', turnId: 't5' })
  const row = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u5', props: prompt('fifth', null) })
  await row.unmount()
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AssistantMessage', requestId: 'late', props: { text: 'done', onScreen: { first: 0, last: 1, of: 2 } } })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  expect(await band.find({ type: 'Text', text: /^#4 continue$/ })).toBeDefined()
})

// The engine reports a row's onScreen only when it changes, so a row that
// stays whole in the viewport is silent while another scrolls past it. A real
// pause between two reports, so reports read together only because they came
// together cannot pass these tests.
const quiet = () => new Promise(resolve => setTimeout(resolve, 200))

// A tool row of the running turn, which no transcript read knows yet.
const runningTool = (onScreen: { first: number; last: number; of: number } | null) => ({
  tool_use_id: 'toolu_running',
  tool: 'Bash',
  input: {},
  isRunning: true,
  isErrored: false,
  isInterrupted: false,
  onScreen,
})

const runFifth = async ($: any, on: any) => {
  world(on)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  const clock = mock.clock(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  await $.turn.start({ text: 'fifth', turnId: 't5' })
  const u5 = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u5', props: prompt('fifth', null) })
  await u5.unmount()
  return clock
}

test('a scroll that brings a whole row to the top keeps the reader under it, not the running turn', async ($, on) => {
  const clock = await runFifth($, on)
  // u3 at the top, u4 whole below it, the running turn's tool row at the bottom.
  const u3 = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u3', props: prompt('continue', { first: 1, last: 1, of: 2 }) })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u4', props: prompt('continue', { first: 0, last: 1, of: 2 }) })
  const tool = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_running', props: runningTool({ first: 0, last: 1, of: 5 }) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  const heavy = async () => (await band.findAll({ type: 'Button' })).map((b: any) => b.props.label).indexOf('┃')
  await clock.settle()
  expect(await heavy()).toBe(2)
  await quiet()
  // Scroll down a row: u3 leaves, u4 now starts at the top but was whole
  // before and stays whole, so only u3 and the tool row report.
  await u3.redraw(prompt('continue', null))
  await tool.redraw(runningTool({ first: 0, last: 2, of: 5 }))
  await clock.advance(200)
  expect(await heavy()).toBe(3)
})

test('a running tool row first drawn at the bottom of the viewport does not take the reader to it', async ($, on) => {
  const clock = await runFifth($, on)
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'u4', props: prompt('continue', { first: 1, last: 1, of: 2 }) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  const heavy = async () => (await band.findAll({ type: 'Button' })).map((b: any) => b.props.label).indexOf('┃')
  await clock.settle()
  expect(await heavy()).toBe(3)
  await quiet()
  // The turn calls a tool; its row is drawn under the viewport's bottom edge
  // before the layout moves the rows above it.
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_running', props: runningTool({ first: 0, last: 1, of: 2 }) })
  await clock.settle()
  expect(await heavy()).toBe(3)
})

const mountRow = ($: any, requestId: string, text: string, onScreen: { first: number; last: number; of: number } | null) =>
  $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId, props: prompt(text, onScreen) })

const heavyIn = async (band: any) => (await band.findAll({ type: 'Button' })).map((b: any) => b.props.label).indexOf('┃')

const horizontalWorld = async ($: any, on: any, transcript = TRANSCRIPT) => {
  const disk = beneath(transcript)
  world(on, {}, transcript, disk)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  const clock = mock.clock(on)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  return { disk, clock }
}

test('a row cut at the viewport top places the reader there, over rows that left untold', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  // u1 was cut at the top, then left in a jump that never said so.
  await mountRow($, 'u1', 'first stored prompt', { first: 1, last: 1, of: 2 })
  await mountRow($, 'u4', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(3)
})

test('a row replayed on screen for a moment, then corrected, moves no one', async ($, on) => {
  const { disk, clock } = await horizontalWorld($, on)
  await mountRow($, 'u2', '<div> why does this overflow?', { first: 0, last: 1, of: 2 })
  await mountRow($, 'u3', 'continue', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
  const before = disk.railRedraws
  // A remounted row replays where it was last seen, and the surface corrects it a frame later.
  const u4 = await mountRow($, 'u4', 'continue', { first: 12, last: 25, of: 26 })
  await clock.advance(13)
  await u4.redraw(prompt('continue', null))
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
  expect(disk.railRedraws).toBe(before)
})

test('scrolling up places the reader at the row that entered at the top last', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  const u3 = await mountRow($, 'u3', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(2)
  await u3.redraw(prompt('continue', { first: 0, last: 1, of: 2 }))
  await mountRow($, 'u2', '<div> why does this overflow?', { first: 1, last: 1, of: 2 })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
})

test('a turn that starts while the person reads leaves the reader where they are', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  await mountRow($, 'u2', '<div> why does this overflow?', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
  await quiet()
  // A continuation moves nothing; its first tool row is drawn at the bottom.
  await $.turn.start({ text: '', turnId: 't5' })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_running', props: runningTool({ first: 0, last: 1, of: 2 }) })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
})

test("rows drawn while a subagent's transcript is in view do not place the reader", async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, view: { agentId: 'a1' } } })
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_sub', props: { ...runningTool({ first: 3, last: 5, of: 9 }), tool_use_id: 'toolu_sub' } })
  await band.redraw(BAND)
  await mountRow($, 'u2', '<div> why does this overflow?', { first: 0, last: 1, of: 2 })
  await clock.advance(200)
  await band.redraw(BAND)
  expect(await heavyIn(band)).toBe(1)
})

test('reports that never pause still redraw the rail within a bounded wait', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  const u2 = await mountRow($, 'u2', '<div> why does this overflow?', { first: 1, last: 1, of: 2 })
  const tool = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_running', props: runningTool({ first: 0, last: 1, of: 9 }) })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(1)
  await u2.redraw(prompt('<div> why does this overflow?', null))
  await mountRow($, 'u3', 'continue', { first: 1, last: 1, of: 2 })
  // A tool row keeps drawing every 30 ms, as a running one does.
  for (let at = 0; at < 150; at += 30) {
    await clock.advance(30)
    await tool.redraw(runningTool({ first: 0, last: 1, of: 9 }))
  }
  expect(await heavyIn(band)).toBe(2)
})

test('the prompt being read stays itself when a rewind drops an earlier one', async ($, on) => {
  const { disk, clock } = await horizontalWorld($, on)
  await mountRow($, 'u4', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(3)
  disk.transcript = jsonl([
    { type: 'user', uuid: 'u1', message: { role: 'user', content: 'first stored prompt' } },
    { type: 'user', uuid: 'u3', message: { role: 'user', content: 'continue' } },
    { type: 'user', uuid: 'u4', message: { role: 'user', content: 'continue' } },
  ])
  disk.mtimeMs = 2
  await stop($)
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(2)
})

test('rows split from one message are seen apart', async ($, on) => {
  const { clock } = await horizontalWorld($, on, SPLIT)
  const top = await drawSplit($, 'UserMessage', SPLIT_IDS.firstRow, { first: 1, last: 1, of: 2 })
  await drawSplit($, 'UserMessage', 'dae2bfb1-3f75-4882-a3e4-000000000001', { first: 0, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(0)
  await quiet()
  // The first row leaves at the top; its sibling stays whole and silent.
  await top.redraw(prompt('first', null))
  await mountRow($, SPLIT_IDS.second, 'second', { first: 0, last: 0, of: 2 })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(0)
})

test('rows that left untold stay gone once a row cut at the top has settled', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  // u1 was cut at the top when the viewport jumped away without it saying so.
  await mountRow($, 'u1', 'first stored prompt', { first: 1, last: 1, of: 2 })
  const u4 = await mountRow($, 'u4', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(3)
  // A scroll up brings u4 whole to the very top; no row is cut there now.
  await u4.redraw(prompt('continue', { first: 0, last: 1, of: 2 }))
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(3)
})

test('a row cut at the top that left untold does not hold the reader when the viewport moves above it', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  // u3 is cut at the top; a long scroll up unmounts it without it saying so.
  await mountRow($, 'u3', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(2)
  // The rows drawn at the new place start whole at the very top.
  await mountRow($, 'u1', 'first stored prompt', { first: 0, last: 1, of: 2 })
  await mountRow($, 'u2', '<div> why does this overflow?', { first: 0, last: 1, of: 2 })
  await clock.advance(200)
  expect(await heavyIn(band)).toBe(0)
})

test('rows that left untold are dropped even while reports never pause', async ($, on) => {
  const { clock } = await horizontalWorld($, on)
  // u1 was cut at the top when the viewport jumped away without it saying so.
  await mountRow($, 'u1', 'first stored prompt', { first: 1, last: 1, of: 2 })
  const tool = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'ToolUse', requestId: 'toolu_running', props: runningTool({ first: 0, last: 1, of: 9 }) })
  const u3 = await mountRow($, 'u3', 'continue', { first: 1, last: 1, of: 2 })
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
  // A running tool row keeps drawing every 30 ms; u3 turns whole at the top meanwhile.
  for (let at = 0; at < 300; at += 30) {
    await clock.advance(30)
    await tool.redraw(runningTool({ first: 0, last: 1, of: 9 }))
    if (at === 150) await u3.redraw(prompt('continue', { first: 0, last: 1, of: 2 }))
  }
  expect(await heavyIn(band)).toBe(2)
})

test('jumps are counted up to the threshold, and the session that reaches it is kept', () => {
  expect(noteJump(undefined, 's1')).toEqual({ jumps: 1 })
  expect(noteJump({ jumps: 4 }, 's1')).toEqual({ jumps: 5 })
  expect(noteJump({ jumps: 9 }, 's2')).toEqual({ jumps: 10, crossedIn: 's2' })
  // Past it nothing changes, so the store is not written on every jump.
  expect(noteJump({ jumps: 10, crossedIn: 's2' }, 's3')).toBeUndefined()
  expect(noteJump({ jumps: 3, asked: true }, 's1')).toBeUndefined()
})

test('the star survey is due once, in a session after the one that reached the threshold', () => {
  expect(isStarDue(undefined, 's1')).toBe(false)
  expect(isStarDue({ jumps: 9 }, 's1')).toBe(false)
  expect(isStarDue({ jumps: 10, crossedIn: 's1' }, 's1')).toBe(false)
  expect(isStarDue({ jumps: 10, crossedIn: 's1' }, 's2')).toBe(true)
  expect(isStarDue({ jumps: 10, crossedIn: 's1', asked: true }, 's2')).toBe(false)
})

const GH_STAR = ['gh', 'api', '--hostname', 'github.com', '--method', 'PUT', 'user/starred/oikon48/prompt-rail', '--silent']
const DUE = { jumps: 10, crossedIn: 's0' }

// A session where the rail is used to jump (the kit answers no scroll to a
// transcript row, so the jump itself is refused), with gh answering `gh`, or
// throwing, as where no process can start.
const starWorld = (on: any, star: unknown, gh: { exitCode: number; stderr?: string } | Error = { exitCode: 0 }) => {
  const disk = beneath()
  const store = world(on, star === undefined ? {} : { star }, TRANSCRIPT, disk)
  const clock = mock.clock(on)
  on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('prompt.submit', ($: any, e: any) => ({ text: e.text }))
  on('session.end', ($: any, e: any) => ({ sessionId: e.sessionId }))
  const runs: { argv: string[]; init: any }[] = []
  on('process.run', ($: any, e: any) => {
    runs.push({ argv: [...e.argv], init: e.init })
    if (gh instanceof Error) throw gh
    return { value: { exitCode: gh.exitCode, stdout: '', stderr: gh.stderr ?? '' } }
  })
  return { disk, store, clock, runs }
}
const jumpWith = ($: any, args: string) => $.command.run({ command: 'prompt-rail', args })
// A click on the first prompt's tick.
const clickFirst = async ($: any) => {
  await drawRow($, 'u1', 'first stored prompt')
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 40) })
  await rail.press({ key: 'jump-0' })
  await rail.unmount()
}
const startStarSession = async ($: any, isInteractive = true) => {
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive })
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
}
// The band, and the survey's buttons in it as a survey row reads them; the
// clock is run on, so a survey drawn there is marked shown.
const bandSurvey = async ($: any, clock: any, surface: 'terminal' | 'desktop' = 'terminal', props: Record<string, unknown> = {}) => {
  const band = await $.ui.mount({ plugin: 'prompt-rail', surface, component: 'AbovePrompt', props: { ...BAND, isCollapsed: false, ...props } })
  await clock.advance(0)
  const buttons = (await band.findAll({ type: 'Button' })).filter((b: any) => b.props.hotkey !== undefined).map((b: any) => `${b.props.hotkey}: ${b.props.label}`)
  return { band, buttons }
}
const SURVEY = ['1: Star it with gh', '0: No thanks']
const CONFIRM = ['1: Yes, star it', '0: Cancel']

for (const surface of SURFACES) {
  test(`on the ${surface}, a jump in a later session shows the star survey, and 1 then 1 again stars the repository with gh`, async ($, on) => {
    const { disk, store, clock, runs } = starWorld(on, DUE)
    await startStarSession($)
    expect((await bandSurvey($, clock, surface)).buttons).toEqual([])
    await clickFirst($)
    const { band, buttons } = await bandSurvey($, clock, surface)
    expect(buttons).toEqual(SURVEY)
    expect(await band.find({ type: 'Text', text: /Star it on GitHub\?/ })).toBeDefined()
    // Marked as asked once drawn, so a reload or another session never shows it again.
    expect(store.get('star')).toEqual(expect.objectContaining({ asked: true }))
    // A first 1 only asks to confirm: a 1 typed to start a prompt stars nothing.
    await band.press({ key: 'star-yes' })
    expect(runs).toEqual([])
    const confirm = await bandSurvey($, clock, surface)
    expect(confirm.buttons).toEqual(CONFIRM)
    await confirm.band.press({ key: 'star-confirm' })
    expect(runs.map(run => run.argv)).toEqual([GH_STAR])
    expect(runs[0]?.init?.env).toEqual(expect.objectContaining({ GH_PROMPT_DISABLED: '1' }))
    expect(disk.toasts.filter(text => text.startsWith('starred'))).toHaveLength(1)
    expect((await bandSurvey($, clock, surface)).buttons).toEqual([])
    await clickFirst($)
    expect((await bandSurvey($, clock, surface)).buttons).toEqual([])
  })
}

test('0 declines: nothing is run, the survey goes and never comes back', async ($, on) => {
  const { clock, runs } = starWorld(on, DUE)
  await startStarSession($)
  await clickFirst($)
  const { band } = await bandSurvey($, clock)
  await band.press({ key: 'star-no' })
  expect(runs).toEqual([])
  expect((await bandSurvey($, clock)).buttons).toEqual([])
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
})

test('0 at the confirmation cancels: nothing is run', async ($, on) => {
  const { clock, runs } = starWorld(on, DUE)
  await startStarSession($)
  await clickFirst($)
  await (await bandSurvey($, clock)).band.press({ key: 'star-yes' })
  await (await bandSurvey($, clock)).band.press({ key: 'star-no' })
  expect(runs).toEqual([])
  expect((await bandSurvey($, clock)).buttons).toEqual([])
})

test('a survey left alone goes after a while', async ($, on) => {
  const { clock } = starWorld(on, DUE)
  await startStarSession($)
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual(SURVEY)
  await clock.advance(30_000)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
})

test('a prompt sent while the survey shows takes it away', async ($, on) => {
  const { clock, runs } = starWorld(on, DUE)
  await startStarSession($)
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual(SURVEY)
  await submit($, 'next question')
  expect((await bandSurvey($, clock)).buttons).toEqual([])
  expect(runs).toEqual([])
})

for (const [name, props] of [['an engine survey holds the band', { hasSurvey: true }], ['the band is collapsed', { isCollapsed: true }]] as const) {
  test(`while ${name}, the survey waits undrawn, unspent and not timed`, async ($, on) => {
    const { store, clock } = starWorld(on, DUE)
    await startStarSession($)
    await clickFirst($)
    await bandSurvey($, clock, 'terminal', props)
    expect(store.get('star')).toEqual(DUE)
    await clock.advance(60_000)
    expect((await bandSurvey($, clock)).buttons).toEqual(SURVEY)
    expect(store.get('star')).toEqual(expect.objectContaining({ asked: true }))
  })
}

test('the survey keeps its place in the below layout', async ($, on) => {
  const { clock } = starWorld(on, DUE)
  await startStarSession($)
  await jumpWith($, 'below')
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual(SURVEY)
})

test('the session that reaches the threshold shows no survey', async ($, on) => {
  const { store, clock } = starWorld(on, { jumps: 9 })
  await startStarSession($)
  await clickFirst($)
  expect(store.get('star')).toEqual({ jumps: 10, crossedIn: 's1' })
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
})

test('a /clear right after reaching the threshold shows no survey in the same sitting', async ($, on) => {
  const { disk, clock } = starWorld(on, { jumps: 9 })
  await startStarSession($)
  await clickFirst($)
  disk.sessionId = 's2'
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  await $.classic.SessionStart({ source: 'clear', session_id: 's2', transcript_path: '/t/s1.jsonl' })
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
})

test('a prompt that does not exist is not counted as a jump', async ($, on) => {
  const { store } = starWorld(on, { jumps: 3 })
  await startStarSession($)
  await jumpWith($, '99')
  expect(store.get('star')).toEqual({ jumps: 3 })
})

test('a jump while a turn runs shows no survey until the turn ends', async ($, on) => {
  const { store, clock } = starWorld(on, DUE)
  await startStarSession($)
  await $.turn.start({ text: 'continue', turnId: 't1' })
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
  expect(store.get('star')).toEqual(DUE)
  await endTurn($, 't1')
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual(SURVEY)
})

test('a session with nobody to answer leaves the survey for a later one', async ($, on) => {
  const { store, clock } = starWorld(on, DUE)
  await startStarSession($, false)
  await clickFirst($)
  expect((await bandSurvey($, clock)).buttons).toEqual([])
  expect(store.get('star')).toEqual(DUE)
})

for (const [name, gh] of [['gh not logged in', { exitCode: 1, stderr: 'gh: To get started with GitHub CLI, please run:  gh auth login\n' }], ['no gh to start', new Error('gh failed to start: ENOENT')]] as const) {
  test(`with ${name}, the confirmed star gives the repository link instead`, async ($, on) => {
    const { disk, clock } = starWorld(on, DUE, gh)
    await startStarSession($)
    await clickFirst($)
    await (await bandSurvey($, clock)).band.press({ key: 'star-yes' })
    await (await bandSurvey($, clock)).band.press({ key: 'star-confirm' })
    expect(disk.toasts.filter(text => text.startsWith('star it at https://github.com/oikon48/prompt-rail'))).toHaveLength(1)
    expect(disk.toasts.filter(text => text.startsWith('starred'))).toEqual([])
  })
}

test('wrapLines folds a prompt into rows of cells, breaking between words where it can', () => {
  expect(wrapLines('abcdef', 3, 3)).toEqual(['abc', 'def'])
  expect(wrapLines('hello world again', 8, 3)).toEqual(['hello', 'world', 'again'])
  expect(wrapLines('a  b\n c', 10, 2)).toEqual(['a b c'])
})

test('wrapLines counts wide characters as two cells and never splits one', () => {
  expect(wrapLines('日本語です', 4, 3)).toEqual(['日本', '語で', 'す'])
  expect(wrapLines('a日本', 2, 3)).toEqual(['a', '日', '本'])
  // A run with no spaces too long for a row is cut where the row ends, not moved to the next.
  expect(wrapLines('#7 日本語の文章です', 8, 3)).toEqual(['#7 日本', '語の文章', 'です'])
})

test('wrapLines ends the last row with an ellipsis when the prompt does not fit', () => {
  expect(wrapLines('abcdefghij', 3, 2)).toEqual(['abc', 'de…'])
  expect(wrapLines('hello world again', 8, 2)).toEqual(['hello', 'world a…'])
  expect(wrapLines('日本語です', 4, 1)).toEqual(['日…'])
})

// The rows a pane card paints, their padding cut off.
const cardRows = (card: any) => (card?.children ?? []).map((row: any) => String((row.children ?? []).join('')).trimEnd())

test('a wide vertical rail reveals the hovered prompt and its turn at the top of the pane', async ($, on) => {
  world(on, {}, TURNS)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 40) })
  // A hidden card per prompt, painted over the top of the pane by its row's hover.
  const card = await rail.find({ key: 'card-0' })
  expect(card?.props).toMatchObject({ display: 'none', position: 'absolute', top: 0, left: 0 })
  expect(cardRows(card)).toEqual(['#1 first', '1m 23s · 4 tools · app.ts, README.md', '', ''])
  expect(cardRows(await rail.find({ key: 'card-1' }))).toEqual(['#2 second', '7s', '', ''])
  // The rows stay as they were: a tick and the prompt on one line.
  expect((await rail.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual([' ─ first', ' ─ second'])
})

test('the card at the top of a wide vertical rail folds a long prompt over its rows', async ($, on) => {
  await drawPrompts($, on)
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: 'm3', props: prompt('why does the rail jump back to the newest prompt after a resume from another folder', null) })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 30) })
  expect(cardRows(await rail.find({ key: 'card-2' }))).toEqual(['#3 why does the rail jump', 'back to the newest prompt', 'after a resume from another…', ''])
  // Unhovered, the top shows the prompt being read, dim.
  expect(await rail.find({ type: 'Text', text: /^#2 second prompt\s*$/ })).toBeDefined()
})

test('a long prompt keeps its three rows in the card, its turn on the row under them', async ($, on) => {
  world(on, {}, jsonl([
    { type: 'user', uuid: 'u1', timestamp: '2026-09-24T00:00:00.000Z', message: { role: 'user', content: 'why does the rail jump back to the newest prompt after a resume from another folder' } },
    { type: 'assistant', uuid: 'a1', timestamp: '2026-09-24T00:00:07.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
  ]))
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 30) })
  expect(cardRows(await rail.find({ key: 'card-0' }))).toEqual(['#1 why does the rail jump', 'back to the newest prompt', 'after a resume from another…', '7s'])
})


test('only the person closing the vertical pane folds the rail away', () => {
  const close = (kind: 'person' | 'plugin' | 'unload', id = 'prompt-rail') => ({ id, origin: { kind } })
  expect(isClosedByHand(close('person'), 'vertical')).toBe(true)
  // The rail's own close (a switch of layout) and an unload are not the person's.
  expect(isClosedByHand(close('plugin'), 'vertical')).toBe(false)
  expect(isClosedByHand(close('unload'), 'vertical')).toBe(false)
  // The desktop keeps the pane in the other layouts too; closing it there is no fold.
  expect(isClosedByHand(close('person'), 'horizontal')).toBe(false)
  expect(isClosedByHand(close('person', 'another-pane'), 'vertical')).toBe(false)
})

const bandOf = ($: any) => $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'AbovePrompt', props: BAND })
const startVertical = async ($: any, on: any, initial: Record<string, unknown> = {}, disk = beneath()) => {
  world(on, { 'session-mode:s1': 'vertical', ...initial }, TRANSCRIPT, disk)
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  return disk
}

test('a rail folded away by hand stays closed, and a line in the band opens it again', async ($, on) => {
  // As the session's own close by hand left it, before a reload of the module.
  const disk = await startVertical($, on, { 'folded:s1': true })
  expect(disk.panes).not.toContain('open prompt-rail')
  // The line names the prompt being read, so the folded rail still tells where the reading is.
  const line = await (await bandOf($)).find({ key: 'reopen' })
  expect(line?.props.label).toMatch(/#\d+\/\d+ \S/)
  await (await bandOf($)).press({ key: 'reopen' })
  expect(disk.panes.at(-1)).toBe('open prompt-rail')
  expect(await (await bandOf($)).find({ key: 'reopen' })).toBeUndefined()
  // Opened again, the next reload seats it as usual.
  disk.panes.length = 0
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  expect(disk.panes).toContain('open prompt-rail')
})

for (const args of ['', 'vertical']) {
  test(`/prompt-rail ${args} unfolds a rail folded away by hand`, async ($, on) => {
    const disk = await startVertical($, on, { 'folded:s1': true })
    await $.command.run({ command: 'prompt-rail', args })
    expect(disk.panes.at(-1)).toBe('open prompt-rail')
    expect(await (await bandOf($)).find({ key: 'reopen' })).toBeUndefined()
  })
}

test('the line also stands in for a pane the terminal has no room to seat, until it is drawn', async ($, on) => {
  const disk = beneath()
  disk.placed = false
  await startVertical($, on, {}, disk)
  expect(await (await bandOf($)).find({ key: 'reopen' })).toBeDefined()
  // A wider terminal seats the waiting pane on its own.
  await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: pane('dock', 30) })
  expect(await (await bandOf($)).find({ key: 'reopen' })).toBeUndefined()
})

test('a fold kept from vertical draws no line in the other layouts', async ($, on) => {
  await startVertical($, on, { 'folded:s1': true })
  await $.command.run({ command: 'prompt-rail', args: 'horizontal' })
  expect(await (await bandOf($)).find({ key: 'reopen' })).toBeUndefined()
})

test('a fold left from vertical is dropped once a session starts in another layout', async ($, on) => {
  // Closed by hand, then /config switched the layout, which reloads the module.
  const store = world(on, { 'session-mode:s1': 'horizontal', 'folded:s1': true })
  await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
  await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
  // So a later switch back to vertical, by /config too, opens the pane as usual.
  expect(store.has('folded:s1')).toBe(false)
})

const SWITCHES: [string, (session: any) => Promise<unknown>][] = [
  ['a /clear the classic hooks tell of', $ => $.classic.SessionStart({ source: 'clear', session_id: 's2', transcript_path: '/t/s2.jsonl' })],
  ['the next turn, with no hook to tell', $ => $.turn.start({ text: 'elsewhere', turnId: 't1' })],
  ['the end of the conversation a /clear left', $ => $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })],
]
for (const [way, tell] of SWITCHES) {
  test(`a fold by hand follows the session into another conversation, found by ${way}`, async ($, on) => {
    const disk = beneath()
    const store = world(on, { 'session-mode:s1': 'vertical', 'folded:s1': true }, TRANSCRIPT, disk)
    on('turn.start', ($: any, e: any) => ({ turnId: e.turnId }))
    on('session.end', ($: any, e: any) => ({ sessionId: e.sessionId }))
    await $.classic.SessionStart({ source: 'resume', session_id: 's1', transcript_path: '/t/s1.jsonl' })
    await $.session.start({ cwd: '/t', surface: 'terminal', isInteractive: true })
    disk.sessionId = 's2'
    await tell($)
    // Kept under the conversation now on screen, so a reload keeps the pane closed.
    expect(store.get('folded:s2')).toBe(true)
    expect(store.has('folded:s1')).toBe(false)
    // Opened again, the fold goes from the conversation that holds it.
    await $.command.run({ command: 'prompt-rail', args: '' })
    expect([...store.keys()].filter(key => key.startsWith('folded:'))).toEqual([])
  })
}

test('a vertical rail taller than its pane keeps a window of rows around the prompt being read', async ($, on) => {
  world(on, {}, jsonl([]))
  for (let i = 1; i <= 10; i++) {
    await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'UserMessage', requestId: `m${i}`, props: prompt(`prompt ${i}`, i === 7 ? { first: 0, last: 3, of: 4 } : null) })
  }
  await $.command.run({ command: 'prompt-rail', args: 'vertical' })
  // Ten rows: the card and its gap take five, a mark above and below two, so three prompts show.
  const rail = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: { ...pane('dock', 30), scroll: { offset: 0, bodyRows: 10 } } })
  const labels = (await rail.findAll({ type: 'Button' })).map(b => b.props.label)
  expect(labels).toEqual([' ─ prompt 6', ' ━ prompt 7', ' ─ prompt 8'])
  expect((await rail.findAll({ type: 'Text', text: /⋮/ })).length).toBe(2)
  await rail.unmount()
  // Too short for the card beside a few rows: the rows alone, still around the one being read.
  const short = await $.ui.mount({ plugin: 'prompt-rail', surface: 'terminal', component: 'Pane', requestId: 'prompt-rail', props: { ...pane('dock', 30), scroll: { offset: 0, bodyRows: 5 } } })
  expect(await short.find({ key: 'card' })).toBeUndefined()
  expect((await short.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual([' ─ prompt 6', ' ━ prompt 7', ' ─ prompt 8'])
})
