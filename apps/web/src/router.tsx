// Code-based TanStack Router. Paths and screen files follow the "Routes" table in CLAUDE.md.
import type { WorkshopKind } from '@osim/core'
import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  redirect,
  useParams,
} from '@tanstack/react-router'
import type { ComponentType } from 'react'
import { ArtifactEditScreen } from './screens/artifacts/ArtifactEditScreen'
import { ArtifactsScreen } from './screens/artifacts/ArtifactsScreen'
import { CharacterScreen } from './screens/characters/CharacterScreen'
import { CharactersScreen } from './screens/characters/CharactersScreen'
import { UiGallery } from './screens/dev/UiGallery'
import { ImportScreen } from './screens/import/ImportScreen'
import { SettingsScreen } from './screens/settings/SettingsScreen'
import { OptimizeScreen } from './screens/team/OptimizeScreen'
import { ResultsScreen } from './screens/team/ResultsScreen'
import { ScriptScreen } from './screens/team/ScriptScreen'
import { TeamLayout } from './screens/team/TeamLayout'
import { TeamOverviewScreen } from './screens/team/TeamOverviewScreen'
import { TeamsScreen } from './screens/teams/TeamsScreen'
import { WeaponsScreen } from './screens/weapons/WeaponsScreen'
import { WorkshopArtifactSetScreen } from './screens/workshop/WorkshopArtifactSetScreen'
import { WorkshopBuffScreen } from './screens/workshop/WorkshopBuffScreen'
import { WorkshopCharacterScreen } from './screens/workshop/WorkshopCharacterScreen'
import { WorkshopCorrectionScreen } from './screens/workshop/WorkshopCorrectionScreen'
import { WorkshopEnemyScreen } from './screens/workshop/WorkshopEnemyScreen'
import { WorkshopLayout, isWorkshopKind } from './screens/workshop/WorkshopLayout'
import { WorkshopTargetScreen } from './screens/workshop/WorkshopTargetScreen'
import { WorkshopWeaponScreen } from './screens/workshop/WorkshopWeaponScreen'
import { AppLayout } from './shell/AppLayout'
import { NotFound, RouteError } from './shell/RouteStates'

const rootRoute = createRootRoute({
  component: AppLayout,
  notFoundComponent: NotFound,
})

// ---- / ----
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/teams', replace: true })
  },
})

// ---- /teams ----
const teamsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'teams' })
const teamsIndexRoute = createRoute({ getParentRoute: () => teamsRoute, path: '/', component: TeamsScreen })

const teamRoute = createRoute({ getParentRoute: () => teamsRoute, path: '$teamId', component: TeamLayout })
const teamOverviewRoute = createRoute({ getParentRoute: () => teamRoute, path: '/', component: TeamOverviewScreen })
const teamScriptRoute = createRoute({ getParentRoute: () => teamRoute, path: 'script', component: ScriptScreen })
const teamOptimizeRoute = createRoute({ getParentRoute: () => teamRoute, path: 'optimize', component: OptimizeScreen })
/** Latest run. ResultsScreen reads the optional runId with useParams({ strict: false }). */
const teamResultsRoute = createRoute({ getParentRoute: () => teamRoute, path: 'results', component: ResultsScreen })
const teamResultsRunRoute = createRoute({ getParentRoute: () => teamRoute, path: 'results/$runId', component: ResultsScreen })

// ---- /characters ----
const charactersRoute = createRoute({ getParentRoute: () => rootRoute, path: 'characters' })
const charactersIndexRoute = createRoute({ getParentRoute: () => charactersRoute, path: '/', component: CharactersScreen })
const characterRoute = createRoute({ getParentRoute: () => charactersRoute, path: '$charKey', component: CharacterScreen })

// ---- /artifacts ----
// The list is the parent's component; new / $artifactId render the edit dialog into its <Outlet/>
// so the dialog sits over the list (EN-Artifact-Edit) and the list keeps its filters.
const artifactsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'artifacts', component: ArtifactsScreen })
const artifactsIndexRoute = createRoute({ getParentRoute: () => artifactsRoute, path: '/' })
const artifactNewRoute = createRoute({ getParentRoute: () => artifactsRoute, path: 'new', component: ArtifactEditScreen })
const artifactEditRoute = createRoute({ getParentRoute: () => artifactsRoute, path: '$artifactId', component: ArtifactEditScreen })

// ---- /weapons ----
const weaponsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'weapons', component: WeaponsScreen })

// ---- /workshop ----
const WORKSHOP_SCREENS: Record<WorkshopKind, ComponentType> = {
  character: WorkshopCharacterScreen,
  buff: WorkshopBuffScreen,
  enemy: WorkshopEnemyScreen,
  target: WorkshopTargetScreen,
  correction: WorkshopCorrectionScreen,
  artifactSet: WorkshopArtifactSetScreen,
  weapon: WorkshopWeaponScreen,
}

/** Picks the Workshop screen for the current kind. Item screens read `itemId` ("new" = create). */
function WorkshopKindScreen() {
  const { kind } = useParams({ from: '/workshop/$kind' })
  const Screen = WORKSHOP_SCREENS[kind]
  return <Screen />
}

const workshopRoute = createRoute({ getParentRoute: () => rootRoute, path: 'workshop' })
const workshopIndexRoute = createRoute({
  getParentRoute: () => workshopRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/workshop/$kind', params: { kind: 'character' }, replace: true })
  },
})
const workshopKindRoute = createRoute({
  getParentRoute: () => workshopRoute,
  path: '$kind',
  params: {
    parse: ({ kind }) => ({ kind: kind as WorkshopKind }),
    stringify: ({ kind }) => ({ kind }),
  },
  beforeLoad: ({ params }) => {
    if (!isWorkshopKind(params.kind)) throw notFound()
  },
  component: WorkshopLayout,
})
const workshopKindIndexRoute = createRoute({
  getParentRoute: () => workshopKindRoute,
  path: '/',
  component: WorkshopKindScreen,
})
const workshopItemRoute = createRoute({
  getParentRoute: () => workshopKindRoute,
  path: '$itemId',
  component: WorkshopKindScreen,
})

// ---- /settings, /import ----
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: 'settings', component: SettingsScreen })
const importRoute = createRoute({ getParentRoute: () => rootRoute, path: 'import', component: ImportScreen })

// ---- /dev/ui (component gallery) ----
const devUiRoute = createRoute({ getParentRoute: () => rootRoute, path: 'dev/ui', component: UiGallery })

const routeTree = rootRoute.addChildren([
  indexRoute,
  teamsRoute.addChildren([
    teamsIndexRoute,
    teamRoute.addChildren([teamOverviewRoute, teamScriptRoute, teamOptimizeRoute, teamResultsRoute, teamResultsRunRoute]),
  ]),
  charactersRoute.addChildren([charactersIndexRoute, characterRoute]),
  artifactsRoute.addChildren([artifactsIndexRoute, artifactNewRoute, artifactEditRoute]),
  weaponsRoute,
  workshopRoute.addChildren([workshopIndexRoute, workshopKindRoute.addChildren([workshopKindIndexRoute, workshopItemRoute])]),
  settingsRoute,
  importRoute,
  devUiRoute,
])

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: NotFound,
  scrollRestoration: true,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
