import { App } from 'aws-cdk-lib'
import { KitchenStack } from './stack.js'

const app = new App({ outdir: 'cdk.out', analyticsReporting: false })
new KitchenStack(app, 'DonnysKitchenFoundation', { env: { region: 'ap-south-1' } })
app.synth()
