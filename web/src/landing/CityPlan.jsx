// The flat plan of the same story, where 3D is not available or not wanted.
import LiteMap from '../areas/console/range/hud/LiteMap.jsx'
import network from '../areas/console/range/fixtures/demo-6.json'
import data from './data.generated.json'
import { demoState } from './demoState.js'
import { landingSession, routeBetween } from './cityScript.js'
import '../areas/console/range/tokens.css'
import '../areas/console/range/range.css'

const nothing = () => {}

export default function CityPlan({ step }) {
  const { step: { id } } = demoState(step)
  const { entryHost, attemptedFrom, attemptedTo } = data.simulation
  const route = id === 'breach' ? routeBetween(network, 'internet', entryHost).path : id === 'result' ? routeBetween(network, attemptedFrom, attemptedTo).path : []
  return <div className="landing-city is-plan" aria-hidden="true"><LiteMap network={network} session={landingSession(step)} selection={null} onSelect={nothing} route={route} /></div>
}
