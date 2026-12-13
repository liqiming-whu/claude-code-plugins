// The persona panel's drawing: a PanelView in, the tree out. It reads no state
// of its own; register.tsx gathers the view and supplies what a press does.

import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'

import { BADGE_COLORS, shortBadge, type PersonaBadge } from './personas'

export type PanelAvatar =
  | { kind: 'raster'; columns: number; rows: number; cells: string }
  | { kind: 'image'; png: string; columns: number; rows: number; alt: string }
  | { kind: 'placeholder'; text: string }

export type PanelRow = { id: string; label: string; suffix: string; badge: PersonaBadge | null; isSet: boolean }

export type PanelView = {
  title: string
  status: string
  badge: PersonaBadge | null
  description: string
  avatar: PanelAvatar | null
  /** The image switch's words, or null for a persona with one image. */
  toggle: string | null
  prompts: readonly string[]
  rows: readonly PanelRow[]
  stats: readonly string[]
  /** The avatar beside the card rather than above its description. */
  wide: boolean
  /** The avatar column's width beside the card: a placeholder wraps inside it. */
  avatarWidth: number
}

export type PanelActions = { pick: (id: string) => void; prompt: (text: string) => void; toggle: () => void }

const FOOTER = '↑↓ 移动 · Enter 选择 · 1–9 切换 · a–c 填入提问 · v 换形象 · Esc 关闭'
const PROMPT_KEYS = ['a', 'b', 'c']

/** Where ↑ or ↓ takes the ring from gallery row `at`: the row above or below, or null to hand the key on. */
export function galleryStep(ids: readonly string[], at: string, key: string): string | null {
  const i = ids.indexOf(at)
  const j = key === 'up' ? i - 1 : key === 'down' ? i + 1 : -1
  return i >= 0 && j >= 0 && j < ids.length ? ids[j]! : null
}

/** What a refused fill tells the person: only where no box exists is a retry no use. */
export function fillRefusalText(refusal: string | undefined): string {
  return refusal === 'no_composer'
    ? '这里的输入框不能由插件填入，请照着面板上的提问直接输入。'
    : '输入框暂时不能填入（可能有对话框挡着），稍后再试。'
}

function statusColor(status: string): string | undefined {
  if (status.startsWith('●')) return BADGE_COLORS.emerald
  if (status.startsWith('已选定')) return BADGE_COLORS.amber
  return undefined
}

export function drawPanel($: EngineInterface, e: RenderInput<'Pane'>, view: PanelView, actions: PanelActions): RenderElement {
  const { Box, Text, Button, Image } = $.ui.resolve(e)

  // A Raster exists on the terminal alone; elsewhere a pixel avatar has no element to be.
  let avatar: RenderElement | null = null
  const a = view.avatar
  if (a?.kind === 'raster') {
    if (e.surface === 'terminal') {
      const { Raster } = $.ui.resolve(e)
      avatar = <Raster key="avatar" columns={a.columns} rows={a.rows} cells={a.cells} />
    } else {
      avatar = <Text dimColor>（像素头像只在终端里显示）</Text>
    }
  } else if (a?.kind === 'image') {
    avatar = <Image key="avatar" source={{ png: a.png }} columns={a.columns} rows={a.rows} alt={a.alt} />
  } else if (a?.kind === 'placeholder') {
    avatar = <Text dimColor>{a.text}</Text>
  }

  const toggle =
    view.toggle === null ? null : (
      <Button key="avatar:toggle" plain hotkey="v" onPress={actions.toggle}>
        {view.toggle}
      </Button>
    )
  const color = statusColor(view.status)
  const heading = (
    <Box flexDirection="column">
      <Text bold>{view.title}</Text>
      {color ? <Text color={color}>{view.status}</Text> : <Text dimColor>{view.status}</Text>}
      {view.badge ? <Text color={BADGE_COLORS[view.badge.tone]}>{view.badge.text}</Text> : null}
    </Box>
  )
  const description = view.description ? <Text dimColor>{view.description}</Text> : null

  // Wide: the avatar and its switch on the left, the card's words on the right.
  // Narrow: as the sketch has it, the name and status first, then the avatar, then the description.
  const card = view.wide ? (
    <Box flexDirection="row" gap={2}>
      {avatar || toggle ? (
        <Box key="avatar:column" flexDirection="column" flexShrink={0} width={view.avatarWidth}>
          {avatar}
          {toggle}
        </Box>
      ) : null}
      <Box flexDirection="column" flexShrink={1}>
        {heading}
        {description}
      </Box>
    </Box>
  ) : (
    <Box flexDirection="column">
      {heading}
      {avatar}
      {toggle}
      {description}
    </Box>
  )

  return (
    <Box flexDirection="column">
      {card}
      {view.prompts.length ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>建议提问</Text>
          {view.prompts.map((text, i) => (
            <Button key={`prompt:${i}`} plain hotkey={PROMPT_KEYS[i]} onPress={() => actions.prompt(text)}>
              {`› ${text}`}
            </Button>
          ))}
        </Box>
      ) : null}
      <Box flexDirection="column" marginTop={1}>
        <Text bold>人设图鉴</Text>
        {view.rows.map((row, i) => (
          <Button
            key={`persona:${row.id}`}
            plain
            hotkey={i < 9 ? String(i + 1) : undefined}
            autoFocus={row.isSet ? true : undefined}
            onPress={() => actions.pick(row.id)}
          >
            {`${row.isSet ? '●' : '○'} ${row.label}${row.suffix}`}
            {row.badge ? <Text color={BADGE_COLORS[row.badge.tone]}>{`  ${shortBadge(row.badge.text)}`}</Text> : null}
          </Button>
        ))}
      </Box>
      {view.stats.length ? (
        <Box flexDirection="column" marginTop={1}>
          {view.stats.map(line => (
            <Text dimColor>{line}</Text>
          ))}
        </Box>
      ) : null}
      <Box marginTop={1}>
        <Text dimColor>{FOOTER}</Text>
      </Box>
    </Box>
  )
}
