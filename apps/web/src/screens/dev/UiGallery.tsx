// /dev/ui — every @osim/ui component in its states, to check the kit against the designs.
// Sample values are taken from the designs (docs/design/source/EN-*.dc.html).
import {
  ArtifactIcon,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  CardHeader,
  CellNote,
  CharacterAvatar,
  Checkbox,
  Chip,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Dot,
  ELEMENT_KEYS,
  ElementBadge,
  ElementDot,
  ElementIcon,
  EmptyState,
  Field,
  IconArrowLeft,
  IconArtifacts,
  IconCharacters,
  IconCheck,
  IconChevronDown,
  IconClose,
  IconCopy,
  IconDownload,
  IconExternal,
  IconFilter,
  IconGrid,
  IconInfo,
  IconLink,
  IconList,
  IconLock,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconScan,
  IconSearch,
  IconSettings,
  IconTeams,
  IconTrash,
  IconUnlock,
  IconWarning,
  IconWeapons,
  IconWorkshop,
  IconButton,
  Input,
  KeyValue,
  MenuRow,
  Notice,
  NumberInput,
  Page,
  PageHeader,
  Popover,
  PopoverContent,
  PopoverTrigger,
  ProgressBar,
  Radio,
  RadioCard,
  RadioGroup,
  RarityBar,
  RarityStars,
  RollPips,
  SearchInput,
  SectionTitle,
  Segmented,
  Select,
  ShareBar,
  Slider,
  Spinner,
  StatLine,
  StatTile,
  StatusDot,
  Switch,
  TBody,
  TFoot,
  THead,
  TabNav,
  TabNavLink,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Textarea,
  Th,
  Token,
  Toolbar,
  ToolbarGroup,
  ToolbarNote,
  Tooltip,
  Tr,
  WeaponIcon,
  elementColor,
  rarityColor,
} from '@osim/ui'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

function Section({ id, title, children, note }: { id: string; title: string; children: ReactNode; note?: string }) {
  return (
    <Card aria-labelledby={id} gap={16}>
      <CardHeader title={title} titleId={id} meta={note} />
      {children}
    </Card>
  )
}

function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {label && <span className="text-12 font-semibold text-muted">{label}</span>}
      <div className="flex flex-wrap items-center gap-2.5">{children}</div>
    </div>
  )
}

const SWATCHES: Array<[string, string[]]> = [
  ['Surfaces', ['bg', 'rail', 'panel', 'card', 'subtle', 'raised']],
  ['Lines', ['line', 'line-soft', 'line-strong']],
  ['Text', ['text', 'text-2', 'muted', 'faint', 'dim']],
  ['Jade', ['jade', 'jade-tint', 'jade-soft', 'jade-line', 'jade-deep', 'on-jade']],
  ['Status', ['warn', 'warn-tint', 'danger', 'danger-tint']],
  ['Rarity', ['r5', 'r4', 'r3', 'r2', 'r1']],
  ['Elements', ['pyro', 'hydro', 'electro', 'cryo', 'anemo', 'geo', 'dendro', 'physical']],
  ['Element tints', ['pyro-tint', 'hydro-tint', 'electro-tint', 'cryo-tint', 'anemo-tint', 'geo-tint', 'dendro-tint', 'physical-tint']],
]

const ICONS = {
  IconTeams,
  IconCharacters,
  IconArtifacts,
  IconWeapons,
  IconWorkshop,
  IconSettings,
  IconPlus,
  IconPlay,
  IconSearch,
  IconFilter,
  IconClose,
  IconChevronDown,
  IconLock,
  IconUnlock,
  IconWarning,
  IconInfo,
  IconCheck,
  IconExternal,
  IconCopy,
  IconLink,
  IconRefresh,
  IconDownload,
  IconScan,
  IconTrash,
  IconGrid,
  IconList,
  IconArrowLeft,
}

const SET_OPTIONS = [
  { value: 'emblem', label: 'Emblem of Severed Fate', dot: '#E26D5C' },
  { value: 'gladiator', label: "Gladiator's Finale", dot: '#B9BEC8' },
  { value: 'noblesse', label: 'Noblesse Oblige', dot: '#E8B04B' },
  { value: 'viridescent', label: 'Viridescent Venerer', dot: '#5ED8B4', hint: '120' },
]

const TEAM = [
  { key: 'raiden', label: 'Raiden', value: 46, color: elementColor('electro') },
  { key: 'xiangling', label: 'Xiangling', value: 32, color: elementColor('pyro') },
  { key: 'xingqiu', label: 'Xingqiu', value: 19, color: elementColor('hydro') },
  { key: 'bennett', label: 'Bennett', value: 3, color: elementColor('pyro') },
]

export function UiGallery() {
  const [pressed, setPressed] = useState<Record<string, boolean>>({ all: true, pyro: false, five: true, four: true })
  const [tokens, setTokens] = useState(['ER ≥ 200%', 'Crit Rate ≥ 60%'])
  const [text, setText] = useState('Beta character A')
  const [search, setSearch] = useState('')
  const [num, setNum] = useState<number | null>(4_000_000)
  const [level, setLevel] = useState<number | null>(20)
  const [sub, setSub] = useState<number | null>(33.4)
  const [set, setSet] = useState<string | undefined>('emblem')
  const [sort, setSort] = useState<string | undefined>('last')
  const [empty, setEmpty] = useState<string | undefined>(undefined)
  const [cb, setCb] = useState({ a: true, b: false, c: true })
  const [sw, setSw] = useState({ a: true, b: false, c: true })
  const [radio, setRadio] = useState('triggered')
  const [mode, setMode] = useState('sim')
  const [range, setRange] = useState([16, 20])
  const [workers, setWorkers] = useState([8])
  const [seg, setSeg] = useState('timeline')
  const [eq, setEq] = useState('all')
  const [view, setView] = useState('grid')
  const [tab, setTab] = useState('skill')
  const [tab2, setTab2] = useState('all')
  const [selectedRow, setSelectedRow] = useState(1)
  const [dialogOpen, setDialogOpen] = useState(false)

  const toggle = (k: string) => setPressed((p) => ({ ...p, [k]: !p[k] }))

  return (
    <Page>
      <PageHeader
        eyebrow={
          <Breadcrumbs>
            <span>Dev</span>
            <span>UI kit</span>
          </Breadcrumbs>
        }
        title="@osim/ui gallery"
        subtitle="Every shared component in its states · compare with docs/design/screens/EN-*.png"
        actions={
          <>
            <SearchInput aria-label="Search the gallery" placeholder="Search (demo)" value={search} onChange={(e) => setSearch(e.target.value)} className="w-[260px]" />
            <Select variant="ghost" size="lg" prefix="Sort:" aria-label="Sort" value={sort} onValueChange={setSort} options={[{ value: 'last', label: 'last simulated' }, { value: 'name', label: 'name' }, { value: 'dps', label: 'team DPS' }]} />
            <Button variant="primary" size="lg" icon={<IconPlus />}>
              New team
            </Button>
          </>
        }
      />

      <Section id="g-tokens" title="Tokens" note="Tailwind: bg-card, text-text-2, border-line, text-jade …">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
          {SWATCHES.map(([group, names]) => (
            <div key={group} className="flex flex-col gap-2">
              <span className="text-12 font-semibold text-muted">{group}</span>
              <div className="flex flex-wrap gap-2">
                {names.map((n) => (
                  <span key={n} className="flex w-[84px] flex-col gap-1 text-11 text-muted">
                    <span className="h-9 rounded-chip border border-line" style={{ background: `var(--color-${n})` }} />
                    {n}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2 border-t border-line pt-3">
          <span className="text-display font-extrabold tracking-[-0.02em]">41,280</span>
          <span className="text-28 font-extrabold">Title 28</span>
          <span className="text-22 font-extrabold">22</span>
          <span className="text-18 font-extrabold">18</span>
          <span className="text-16 font-extrabold">16 card title</span>
          <span className="text-14">14 body</span>
          <span className="text-13 text-muted">13 muted</span>
          <span className="text-12 text-muted">12 meta</span>
          <span className="text-nav font-semibold">10.5 nav</span>
          <span className="font-mono text-13 text-code">mono raiden burst;</span>
        </div>
      </Section>

      <Section id="g-buttons" title="Button · IconButton">
        <Row label="Variants (md)">
          <Button variant="primary">Simulate</Button>
          <Button>Suggest build</Button>
          <Button variant="soft">Simulate</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="link">Reset all</Button>
          <Button variant="dashed">+ add row</Button>
          <Button variant="danger" icon={<IconTrash />}>
            Delete
          </Button>
          <Button variant="danger-outline">Clear…</Button>
          <Button variant="jade-outline">Compare</Button>
          <span className="rounded-tile bg-jade-tint p-2">
            <Button variant="tint-outline">Clear</Button>
          </span>
          <Button disabled>Disabled</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
        </Row>
        <Row label="Sizes xs · sm · md · lg, icons, link as button">
          <Button size="xs">xs</Button>
          <Button size="sm" variant="primary">
            + New
          </Button>
          <Button size="md">Open</Button>
          <Button size="lg" icon={<IconCopy />}>
            Copy config
          </Button>
          <Button size="lg" icon={<IconLink />}>
            Share link
          </Button>
          <Button size="lg" variant="primary" icon={<IconRefresh />}>
            Run again
          </Button>
          <Button size="lg" iconAfter={<IconChevronDown size={12} className="text-muted" />}>
            1000 iterations
          </Button>
          <Button asChild size="lg" icon={<IconDownload />}>
            <Link to="/import">Import (link)</Link>
          </Button>
        </Row>
        <Row label="IconButton: ghost · secondary · soft · danger · pressed (view toggle)">
          <IconButton label="Close" icon={<IconClose size={18} />} />
          <IconButton label="Lock" variant="secondary" size="md" icon={<IconUnlock />} />
          <IconButton label="Unlock" variant="soft" size="md" icon={<IconLock />} />
          <IconButton label="Delete" variant="danger" icon={<IconTrash />} />
          <span className="flex rounded-tile bg-card p-[3px]">
            <IconButton label="Grid view" pressed={view === 'grid'} onClick={() => setView('grid')} icon={<IconGrid size={18} />} />
            <IconButton label="List view" pressed={view === 'list'} onClick={() => setView('list')} icon={<IconList size={18} />} />
          </span>
          <IconButton label="Disabled" disabled icon={<IconPlus />} />
        </Row>
      </Section>

      <Section id="g-chips" title="Chip · Token · Badge · StatusDot · Dot">
        <Row label="Pill chips with dots (filters)">
          <Chip selected={pressed['all']} onClick={() => toggle('all')} dot="conic-gradient(#FF6B4A 0 51deg, #4C9BFF 0 103deg, #A77BF3 0 154deg, #8FD6F0 0 206deg, #5ED8B4 0 257deg, #F2C04D 0 309deg, #9BD14B 0 360deg)">
            All
          </Chip>
          {(['pyro', 'hydro', 'electro'] as const).map((e) => (
            <Chip key={e} selected={pressed[e]} onClick={() => toggle(e)} dot={elementColor(e)}>
              {e[0]?.toUpperCase() + e.slice(1)}
            </Chip>
          ))}
          <Chip selected={pressed['five']} onClick={() => toggle('five')} dot={rarityColor(5)} dotShape="square">
            5★
          </Chip>
          <Chip selected={pressed['four']} onClick={() => toggle('four')} dot={rarityColor(4)} dotShape="square">
            4★
          </Chip>
          <Chip disabled>Disabled</Chip>
        </Row>
        <Row label="Square chips (sm) · count · removable">
          <Chip shape="square" size="sm" selected>
            All
          </Chip>
          <Chip shape="square" size="sm" dot="#3CCF9E">
            Damage
          </Chip>
          <Chip shape="square" size="sm" dot="#4C9BFF" count={34}>
            Reactions
          </Chip>
          <Chip shape="square" selected onRemove={() => undefined} dot="#E26D5C">
            Emblem 4
          </Chip>
          {tokens.map((t) => (
            <Token key={t} onRemove={() => setTokens((x) => x.filter((y) => y !== t))}>
              {t}
            </Token>
          ))}
          <Button variant="dashed" size="xs" onClick={() => setTokens((x) => [...x, `ATK ≥ ${1000 + x.length}`])}>
            + constraint
          </Button>
        </Row>
        <Row label="Badges: neutral · jade · solid · warn · danger · outline · dark · mono · pill">
          <Badge>Script v12</Badge>
          <Badge strong>+20</Badge>
          <Badge tone="jade" dot="#3CCF9E">
            Uses Workshop content
          </Badge>
          <Badge tone="jade">New</Badge>
          <Badge tone="solid" strong size="sm">
            Active
          </Badge>
          <Badge tone="warn">unverified</Badge>
          <Badge tone="warn" strong>
            Missing
          </Badge>
          <Badge tone="danger">failed</Badge>
          <Badge tone="outline">Inactive</Badge>
          <span className="rounded-tile bg-electro-tint p-3">
            <Badge tone="dark" shape="pill" size="lg" strong>
              46%
            </Badge>
          </span>
          <Badge mono>v11</Badge>
          <Badge dot="#F2B84B">Needs optimized-sim extension</Badge>
        </Row>
        <Row label="StatusDot">
          <StatusDot status="ready" />
          <StatusDot status="needs-extension" />
          <StatusDot status="unsupported" />
          <StatusDot status="idle" label="Not running" />
          <StatusDot status="ok" label="Syntax valid" />
          <StatusDot status="warn" label="Out of date" tone="neutral" />
          <StatusDot status="ok" label={null} />
          <span className="inline-flex items-center gap-2 text-13">
            <Dot color="#E26D5C" /> Emblem of Severed Fate
          </span>
          <span className="inline-flex items-center gap-2 text-13">
            <Dot color={rarityColor(5)} shape="square" size={10} /> Engulfing Lightning R1
          </span>
        </Row>
      </Section>

      <Section id="g-form" title="Field · Input · NumberInput · Select · Textarea">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
          <Field label="Name" hint="Shown in lists and shared links.">
            <Input value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="HP (each target)">
            <NumberInput value={num} onValueChange={setNum} min={1} />
          </Field>
          <Field label="Swap delay" hint="60 frames = 1 s">
            <NumberInput value={12} onValueChange={() => undefined} trailing="frames" align="left" />
          </Field>
          <Field label="Level" aside="+20 · max">
            <NumberInput value={level} onValueChange={setLevel} min={0} max={20} steppers decrementLabel="Lower level" incrementLabel="Raise level" />
          </Field>
          <Field label="CRIT DMG roll">
            <NumberInput value={sub} onValueChange={setSub} step={0.1} trailing="%" className="w-[110px]" />
          </Field>
          <Field label="UID" error="Enter 9 digits">
            <Input placeholder="9-digit UID" inputMode="numeric" defaultValue="70123" />
          </Field>
          <Field label="Address">
            <Input mono weight="normal" defaultValue="http://localhost:54321" />
          </Field>
          <Field label="Disabled">
            <Input disabled defaultValue="Read-only value" />
          </Field>
          <Field label="Set">
            <Select value={set} onValueChange={setSet} options={SET_OPTIONS} />
          </Field>
          <Field label="Main stat">
            <Select value={empty} onValueChange={setEmpty} placeholder="Any main stat" size="md" options={[{ value: 'cr', label: 'CRIT Rate' }, { value: 'cd', label: 'CRIT DMG' }, { value: 'atk', label: 'ATK%' }]} />
          </Field>
          <Field label="Invalid select" error="Pick a target">
            <Select value={undefined} onValueChange={() => undefined} placeholder="Choose…" options={[{ value: 'a', label: 'A' }]} />
          </Field>
          <Field label="Note">
            <Textarea defaultValue="Two N3C combos fit in the standard burst window." />
          </Field>
        </div>
        <div className="flex max-w-[360px] flex-col gap-2.5 border-t border-line pt-3">
          <span className="text-12 font-semibold text-muted">Inline fields (For simulation)</span>
          <Field label="Normal chain (4 hits)" layout="inline">
            <NumberInput value={2.1} onValueChange={() => undefined} format={(v) => `${v.toFixed(2)} s`} size="sm" className="w-24" />
          </Field>
          <Field label="Burst energy" layout="inline">
            <NumberInput value={70} onValueChange={() => undefined} size="sm" className="w-24" />
          </Field>
        </div>
      </Section>

      <Section id="g-toggles" title="Checkbox · Switch · Radio · RadioCard · Slider">
        <Row label="Checkbox sizes / states">
          <Checkbox size="sm" checked={cb.a} onCheckedChange={(v) => setCb({ ...cb, a: v })} aria-label="Small" />
          <Checkbox checked={cb.b} onCheckedChange={(v) => setCb({ ...cb, b: v })} aria-label="Select Raiden National for comparison" />
          <Checkbox size="lg" checked={cb.c} onCheckedChange={(v) => setCb({ ...cb, c: v })} aria-label="Select artifact" />
          <Checkbox checked="indeterminate" onCheckedChange={() => undefined} label="Some sets selected" />
          <Checkbox checked={cb.a} onCheckedChange={(v) => setCb({ ...cb, a: v })} label="Emblem of Severed Fate" />
          <Checkbox checked={false} disabled onCheckedChange={() => undefined} label="Disabled" />
        </Row>
        <Row label="Switch">
          <Switch checked={sw.a} onCheckedChange={(v) => setSw({ ...sw, a: v })} aria-label="Prefilter by target" />
          <Switch checked={sw.b} onCheckedChange={(v) => setSw({ ...sw, b: v })} label="Only characters in a team" />
          <Switch
            checked={sw.c}
            onCheckedChange={(v) => setSw({ ...sw, c: v })}
            label="Allow taking artifacts from other characters"
            description="Results say whose artifact is used; equipping asks before moving it"
          />
          <Switch checked={false} disabled onCheckedChange={() => undefined} label="Disabled" />
        </Row>
        <Row label="Radio (horizontal)">
          <RadioGroup aria-label="When" orientation="horizontal" value={radio} onValueChange={setRadio}>
            <Radio value="always" label="Always (permanent)" />
            <Radio value="triggered" label="Triggered by an event" />
            <Radio value="never" label="Disabled option" disabled />
          </RadioGroup>
        </Row>
        <RadioGroup aria-label="Optimize mode" orientation="horizontal" value={mode} onValueChange={setMode} className="grid! grid-cols-2 items-stretch! gap-3.5">
          <RadioCard value="sim" title="By simulation" meta="realistic · slow">
            Each candidate build is simulated with the team: rotation, energy, reactions and buff durations all count toward the result.
          </RadioCard>
          <RadioCard value="target" title="By target" meta="instant · thousands of builds">
            A single formula is maximized, for example Raiden burst damage or a custom target you write in the Workshop.
          </RadioCard>
        </RadioGroup>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6">
          <Field label="Level" aside={`+${range[0]} to +${range[1]}`}>
            <Slider
              value={range}
              onValueChange={setRange}
              min={0}
              max={20}
              step={4}
              thumbLabels={['Lowest level', 'Highest level']}
              formatValue={(v) => `+${v}`}
              marks={[0, 4, 8, 12, 16, 20].map((v) => ({ value: v, label: `+${v}` }))}
            />
          </Field>
          <Field label="Workers" aside={workers[0]}>
            <Slider value={workers} onValueChange={setWorkers} min={1} max={30} thumbLabels={['Workers']} marks={[{ value: 1, label: '1' }, { value: 30, label: '30' }]} />
          </Field>
        </div>
      </Section>

      <Section id="g-seg" title="Segmented · Tabs · TabNav">
        <Row label="Segmented sm · md · lg (on card) and full width">
          <Segmented aria-label="Talent" size="sm" value={tab} onValueChange={setTab} options={[{ value: 'normal', label: 'Normal' }, { value: 'skill', label: 'Skill' }, { value: 'burst', label: 'Burst' }]} />
          <Segmented aria-label="Rotation view" value={seg} onValueChange={setSeg} options={[{ value: 'timeline', label: 'Timeline' }, { value: 'script', label: 'Script' }]} />
          <Segmented
            aria-label="Weapon type"
            size="lg"
            value={tab2}
            onValueChange={setTab2}
            options={[{ value: 'all', label: 'All' }, { value: 'sword', label: 'Sword' }, { value: 'claymore', label: 'Claymore' }, { value: 'polearm', label: 'Polearm', disabled: true }]}
          />
          <div className="w-[260px]">
            <Segmented aria-label="Equipped" fullWidth value={eq} onValueChange={setEq} options={[{ value: 'all', label: 'All' }, { value: 'eq', label: 'Equipped' }, { value: 'uneq', label: 'Unequipped', grow: 1.3 }]} />
          </div>
        </Row>
        <Row label="TabNav (links; team sub-tabs, surface page) — static demo with `active`">
          <div className="rounded-tile bg-bg p-3">
            <TabNav aria-label="Demo sections">
              <TabNavLink href="#g-seg" active>
                Overview
              </TabNavLink>
              <TabNavLink href="#g-seg">Script</TabNavLink>
              <TabNavLink href="#g-seg">Optimize</TabNavLink>
              <TabNavLink href="#g-seg">Results</TabNavLink>
            </TabNav>
          </div>
          <TabNav aria-label="Demo underline" variant="underline">
            <TabNavLink href="#g-seg" active>
              Overview
            </TabNavLink>
            <TabNavLink href="#g-seg">Script</TabNavLink>
          </TabNav>
        </Row>
        <Tabs value={tab} onValueChange={setTab}>
          <div className="flex flex-col gap-3">
            <TabsList aria-label="Talent (Tabs)" variant="underline">
              <TabsTrigger value="normal">Normal</TabsTrigger>
              <TabsTrigger value="skill">Skill</TabsTrigger>
              <TabsTrigger value="burst">Burst</TabsTrigger>
            </TabsList>
            <TabsContent value="normal" className="text-13 text-muted">
              Normal attack multipliers.
            </TabsContent>
            <TabsContent value="skill" className="text-13 text-muted">
              Skill multipliers (Tabs share state with the Segmented "Talent" control above).
            </TabsContent>
            <TabsContent value="burst" className="text-13 text-muted">
              Burst multipliers.
            </TabsContent>
          </div>
        </Tabs>
      </Section>

      <Section id="g-table" title="Table" note="Click a row to select it">
        <Table aria-labelledby="g-table" minWidth={760}>
          <THead>
            <Tr>
              <Th style={{ width: '22%' }}>Team</Th>
              <Th style={{ width: '15%' }}>When</Th>
              <Th align="right">Iterations</Th>
              <Th align="right">Team DPS</Th>
              <Th align="right">Change vs previous run</Th>
              <Th className="pl-6">Script version</Th>
            </Tr>
          </THead>
          <TBody>
            {[
              ['Raiden National', 'Today, 13:20', '1000', '41,280', '+1.8%', 'v12', 'current'],
              ['Raiden National', 'Today, 12:47', '1000', '40,550', '−2.3%', 'v11', ''],
              ['Ayaka Freeze', 'Today, 12:04', '1000', '38,900', '+0.6%', 'v7', 'current'],
              ['Raiden Hypercarry', 'Yesterday, 20:51', '500', '34,660', 'First run', 'v4', ''],
            ].map((r, i) => (
              <Tr key={`${r[0]}-${r[1]}`} selected={i === selectedRow} interactive onClick={() => setSelectedRow(i)}>
                <Th scope="row">{r[0]}</Th>
                <Td>{r[1]}</Td>
                <Td align="right">{r[2]}</Td>
                <Td align="right" strong>
                  {r[3]}
                </Td>
                <Td
                  align="right"
                  className={r[4]?.startsWith('+') ? 'font-semibold text-jade' : r[4]?.startsWith('−') ? 'font-semibold text-danger' : 'text-muted'}
                >
                  {r[4]}
                </Td>
                <Td className="pl-6">
                  <Badge mono size="sm" className="text-text">
                    {r[5]}
                  </Badge>
                  {r[6] && <CellNote>{r[6]}</CellNote>}
                </Td>
              </Tr>
            ))}
          </TBody>
          <TFoot>
            <Tr>
              <Th scope="row">Total</Th>
              <Td />
              <Td align="right">3500</Td>
              <Td align="right">—</Td>
              <Td />
              <Td />
            </Tr>
          </TFoot>
        </Table>
        <Table density="sm" framed aria-label="Dense framed table" minWidth={480}>
          <THead>
            <Tr>
              <Th>Change</Th>
              <Th>Item</Th>
              <Th>Detail</Th>
            </Tr>
          </THead>
          <TBody>
            <Tr>
              <Td>
                <Badge tone="jade" strong size="sm">
                  New
                </Badge>
              </Td>
              <Th scope="row">Sucrose</Th>
              <Td className="text-text-2">Character · Lv 80 · C4</Td>
            </Tr>
            <Tr>
              <Td>
                <Badge tone="warn" strong size="sm">
                  Missing
                </Badge>
              </Td>
              <Th scope="row">9 artifacts</Th>
              <Td className="text-text-2">9 artifacts not in file · 2 locked, none equipped</Td>
            </Tr>
          </TBody>
        </Table>
      </Section>

      <Section id="g-overlay" title="Dialog · Tooltip · Popover">
        <Row>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="primary">Open dialog</Button>
            </DialogTrigger>
            <DialogContent
              title="Edit artifact"
              description="From a screenshot scan · 2 of 5 waiting for review"
              footerNotice={
                <Notice action={<a href="#g-overlay">Show it</a>}>
                  Looks like an artifact you already have (98% match) — Ornate Kabuto on Raiden
                </Notice>
              }
              footer={
                <>
                  <Button variant="danger" size="lg" icon={<IconTrash />}>
                    Delete
                  </Button>
                  <span className="flex-1" />
                  <DialogClose asChild>
                    <Button size="lg">Cancel</Button>
                  </DialogClose>
                  <Button variant="primary" size="lg" onClick={() => setDialogOpen(false)}>
                    Save
                  </Button>
                </>
              }
            >
              <div className="grid grid-cols-2 gap-3.5">
                <Field label="Set">
                  <Select value={set} onValueChange={setSet} options={SET_OPTIONS} />
                </Field>
                <Field label="Level">
                  <NumberInput value={level} onValueChange={setLevel} min={0} max={20} steppers />
                </Field>
                <Field label="Slot" className="col-span-2">
                  <Segmented aria-label="Slot" size="lg" fullWidth value="circlet" onValueChange={() => undefined} options={['Flower', 'Plume', 'Sands', 'Goblet', 'Circlet'].map((s) => ({ value: s.toLowerCase(), label: s }))} />
                </Field>
              </div>
            </DialogContent>
          </Dialog>
          <Tooltip content="Runs the team script 1000 times">
            <Button>Hover or focus me</Button>
          </Tooltip>
          <Tooltip content="Lock this artifact" side="bottom">
            <IconButton label="Lock" variant="secondary" size="md" icon={<IconLock />} />
          </Tooltip>
          <Popover>
            <PopoverTrigger asChild>
              <Button iconAfter={<IconChevronDown size={12} />}>Popover menu</Button>
            </PopoverTrigger>
            <PopoverContent flush heading="Xiangling actions" aria-label="Xiangling actions" className="w-[330px]">
              <div className="py-1 [&_button:first-child>span:first-child]:font-mono">
                <MenuRow hint="Guoba · ready in 4.2 s">
                  <span className="font-mono">skill</span>
                </MenuRow>
                <MenuRow hint={<span className="text-warn">on cooldown (11 s)</span>}>
                  <span className="font-mono">burst</span>
                </MenuRow>
                <MenuRow hint="normal attack chain">
                  <span className="font-mono">attack</span>
                </MenuRow>
              </div>
            </PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <Button>Popover panel</Button>
            </PopoverTrigger>
            <PopoverContent aria-label="Constraint" className="w-[260px]">
              <div className="flex flex-col gap-3">
                <Field label="Stat">
                  <Select value="er" onValueChange={() => undefined} options={[{ value: 'er', label: 'Energy Recharge' }]} />
                </Field>
                <Field label="At least">
                  <NumberInput value={200} onValueChange={() => undefined} trailing="%" />
                </Field>
              </div>
            </PopoverContent>
          </Popover>
        </Row>
      </Section>

      <Section id="g-data" title="ProgressBar · ShareBar · RollPips · RarityStars">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-6">
          <div className="flex flex-col gap-3">
            <div className="flex justify-between text-12">
              <span className="text-muted">Substat efficiency</span>
              <strong>88%</strong>
            </div>
            <ProgressBar value={0.88} />
            <div className="flex justify-between text-13">
              <span className="font-semibold">Verifying by simulation</span>
              <span className="text-muted">142 / 200 candidates</span>
            </div>
            <ProgressBar value={142} max={200} height={6} track="bg" label="Verifying by simulation" valueText="142 of 200 candidates" />
            {[
              ['Overloaded', 14, elementColor('pyro')],
              ['Electro-Charged', 11, elementColor('electro')],
              ['Vaporize', 9, elementColor('hydro')],
            ].map(([n, v, c]) => (
              <div key={String(n)} className="flex items-center gap-3 text-13">
                <span className="w-[120px] font-semibold">{n}</span>
                <ProgressBar value={Number(v)} max={14} height={10} color={String(c)} track="bg" className="flex-1" />
                <strong className="w-7 text-right font-extrabold">{v}</strong>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-4">
            <ShareBar segments={TEAM} label="Damage share" legend />
            <ShareBar segments={TEAM} height={6} label="DPS share" />
            <ShareBar
              segments={[
                { key: 'e', label: 'Electro', value: 18200, color: elementColor('electro') },
                { key: 'p', label: 'Pyro', value: 15520, color: elementColor('pyro') },
                { key: 'h', label: 'Hydro', value: 6980, color: elementColor('hydro') },
                { key: 'ph', label: 'Physical', value: 580, color: elementColor('physical') },
              ]}
              height={16}
              label="Damage by element"
              legend
              legendLayout="grid"
              legendExtra={(s) => new Intl.NumberFormat('en').format(s.value)}
            />
            <ShareBar segments={[]} height={6} label="DPS share" />
          </div>
          <div className="flex flex-col gap-2.5">
            <StatLine label="CRIT DMG" middle={<RollPips rolls={5} />} value="33.4%" />
            <StatLine label="ATK" middle={<RollPips rolls={1} />} value="4.7%" />
            <StatLine label="Energy Recharge" middle={<RollPips rolls={2} />} value="5.8%" />
            <StatLine label="Elemental Mastery" middle={<RollPips rolls={0} />} value="23" />
            <div className="flex items-center gap-3 text-13">
              <RollPips rolls={3} size={6} /> <span className="text-12 font-semibold text-muted">rolls: 3 (size 6)</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-13">
              <span className="text-muted">
                Polearm · <RarityStars rarity={5} />
              </span>
              <RarityStars rarity={5} variant="full" />
              <RarityStars rarity={4} variant="full" />
              <RarityStars rarity={3} variant="full" />
            </div>
            <Card bordered padding="none" gap={0} className="w-[220px] overflow-hidden">
              <RarityBar rarity={5} />
              <div className="p-3 text-13 font-semibold">RarityBar on a card</div>
            </Card>
          </div>
        </div>
      </Section>

      <Section id="g-game" title="Elements · CharacterAvatar · WeaponIcon · ArtifactIcon" note="Images load lazily from GO assets; initials while loading or for custom keys">
        <Row label="ElementIcon · ElementDot · ElementBadge">
          {ELEMENT_KEYS.map((e) => (
            <span key={e} className="inline-flex items-center gap-1.5 text-13">
              <ElementIcon element={e} size={18} />
              <ElementDot element={e} />
            </span>
          ))}
          <span className="rounded-tile bg-electro-tint p-3">
            <ElementBadge element="electro" />
          </span>
          <ElementBadge element="Hydro" tone="plain" />
        </Row>
        <Row label="CharacterAvatar: sizes, circle, front icon, Traveler (M), custom key fallback, no key">
          <CharacterAvatar charKey="RaidenShogun" name="Raiden Shogun" element="electro" size={58} />
          <CharacterAvatar charKey="Xiangling" name="Xiangling" element="pyro" size={58} />
          <CharacterAvatar charKey="Xingqiu" name="Xingqiu" element="hydro" size={40} />
          <CharacterAvatar charKey="Bennett" name="Bennett" element="pyro" size={32} shape="circle" />
          <CharacterAvatar charKey="Nahida" name="Nahida" element="dendro" size={58} variant="icon" />
          <CharacterAvatar charKey="TravelerAnemo" name="Traveler" element="anemo" size={58} gender="M" />
          <CharacterAvatar charKey="custom:beta-a" name="Beta character A" element="hydro" size={58} />
          <CharacterAvatar name="Kaedehara Kazuha" element="anemo" size={58} />
          <div className="relative flex h-[140px] w-[230px] items-center justify-center overflow-hidden rounded-card bg-electro-tint">
            <span aria-hidden="true" className="text-[64px] font-extrabold tracking-[-0.04em] opacity-50" style={{ color: elementColor('electro') }}>
              RS
            </span>
            <span className="absolute top-2.5 left-2.5">
              <ElementBadge element="electro" />
            </span>
          </div>
        </Row>
        <Row label="WeaponIcon · ArtifactIcon (rarity edge; unknown key → generic icon)">
          <WeaponIcon weaponKey="EngulfingLightning" rarity={5} name="Engulfing Lightning" />
          <WeaponIcon weaponKey="TheCatch" rarity={4} size={40} />
          <WeaponIcon weaponKey="BlackTassel" rarity={3} size={40} />
          <WeaponIcon weaponKey="custom:beta-weapon" rarity={5} />
          <ArtifactIcon setKey="EmblemOfSeveredFate" slotKey="circlet" rarity={5} name="Emblem circlet" />
          <ArtifactIcon setKey="GladiatorsFinale" slotKey="plume" rarity={5} size={40} />
          <ArtifactIcon setKey="NoblesseOblige" slotKey="flower" rarity={4} size={40} />
          <ArtifactIcon slotKey="sands" />
        </Row>
      </Section>

      <Section id="g-layout" title="PageHeader · Toolbar · Card · KeyValue · StatTile · EmptyState · Notice">
        <div className="rounded-tile border border-line-soft p-4">
          <PageHeader
            eyebrow="Workshop / Custom character · version 3 · saved 2 min ago"
            title="Beta character A"
            badges={
              <>
                <Badge>Source: 6.x beta notes</Badge>
                <Badge tone="warn">unverified</Badge>
              </>
            }
            actions={
              <>
                <Button size="lg">Duplicate</Button>
                <Button size="lg" variant="primary">
                  Try in team
                </Button>
              </>
            }
          />
        </div>
        <Toolbar surface="card">
          <ToolbarGroup label="Element">
            <Chip selected dot={elementColor('electro')}>
              Electro
            </Chip>
            <Chip dot={elementColor('pyro')}>Pyro</Chip>
          </ToolbarGroup>
          <ToolbarGroup label="Weapon">
            <Segmented aria-label="Weapon" value="all" onValueChange={() => undefined} options={[{ value: 'all', label: 'All' }, { value: 'sword', label: 'Sword' }, { value: 'bow', label: 'Bow' }]} />
          </ToolbarGroup>
          <Switch checked={false} onCheckedChange={() => undefined} label="Only characters in a team" />
          <ToolbarNote>Team DPS from each team's last simulation · sample data</ToolbarNote>
        </Toolbar>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3.5">
          <Card selected>
            <CardHeader title="Selected card" actions={<Checkbox checked onCheckedChange={() => undefined} aria-label="Selected" />} />
            <span className="text-12 text-muted">Raiden, Xiangling, Xingqiu, Bennett</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-22 font-extrabold tracking-[-0.01em]">41,280</span>
              <span className="text-12 text-muted">team DPS</span>
            </div>
            <Notice shape="inline">Out of date — Bennett's artifact changed</Notice>
            <ShareBar segments={TEAM} height={6} label="DPS share" />
            <div className="mt-auto flex gap-2">
              <Button block>Open</Button>
              <Button block variant="soft">
                Simulate
              </Button>
            </div>
          </Card>
          <Card bordered>
            <CardHeader title="Bordered card" meta="sample data" />
            <div className="grid grid-cols-3 gap-1.5">
              <StatTile size="sm" label="CR" value="68.4%" />
              <StatTile size="sm" label="CD" value="142.1%" />
              <StatTile size="sm" label="ER" value="268%" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <StatLine layout="inline" label="CR" value="68.4" />
              <StatLine layout="inline" label="CD" value="142.1" />
              <StatLine layout="inline" label="ER" value="268" />
            </div>
          </Card>
          <Card tone="jade">
            <SectionTitle size="sm">Simulation found a better setup: team DPS +6.2%</SectionTitle>
            <span className="text-12 text-jade-soft">Swap the Circlet to Crit DMG, lower ER to 250%</span>
            <Button variant="jade-outline">
              Compare
            </Button>
          </Card>
          <Card tone="outline" padding="none">
            <EmptyState icon={<IconPlus size={20} />} title="New team" description="Pick four characters from Database 1, or paste a gcsim config" />
          </Card>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5">
          <StatTile tone="card" size="lg" label="Team DPS" value="41,280" sub="±1,940 standard deviation" className="bg-raised" />
          <StatTile tone="raised" size="lg" label="Energy" value={<span className="text-22">All bursts ready</span>} valueColor="var(--color-jade)" sub="lowest: Xingqiu, 99.2% on time" />
          <StatTile label="HP" value="20,834" />
          <StatTile label="Crit DMG" value="142.1%" />
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-6">
          <KeyValue
            items={[
              { key: 'v', label: 'optimized-sim', value: '0.1.0' },
              { key: 'e', label: 'Simulation engine', value: 'optimized-sim build of gcsim · WebAssembly' },
              { key: 'g', label: 'Game data', value: 'Version 6.2 · updated 2026-12-05' },
            ]}
          />
          <div className="flex flex-col gap-2.5">
            <Notice>Bennett's artifact changed — result is out of date</Notice>
            <Notice tone="info">All 41 characters are supported by the simulator</Notice>
            <Notice tone="error" urgent>
              The engine stopped: config line 27 is invalid
            </Notice>
            <Notice tone="neutral">Beta character A lives only in Workshop and is not touched</Notice>
            <div className="flex flex-wrap items-center gap-3">
              <Notice shape="pill">Out of date</Notice>
              <Spinner />
              <Spinner size={14} label="Loading" />
            </div>
          </div>
        </div>
        <Card tone="raised" padding="none">
          <EmptyState title="No runs yet" description="Simulate the team to see DPS, the damage share and the event log." action={<Button variant="primary" icon={<IconPlay size={14} />}>Simulate</Button>} />
        </Card>
      </Section>

      <Section id="g-icons" title="Icons" note="packages/ui/src/icons.tsx">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
          {Object.entries(ICONS).map(([name, Icon]) => (
            <span key={name} className="flex items-center gap-2 rounded-chip bg-raised px-2.5 py-2 text-11 text-muted">
              <Icon size={18} className="text-text" />
              {name.replace('Icon', '')}
            </span>
          ))}
        </div>
      </Section>
    </Page>
  )
}
