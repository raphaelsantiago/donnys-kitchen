import { App, BootstraplessSynthesizer } from 'aws-cdk-lib'
import { HostingStack } from './hosting.js'
import { KitchenStack } from './stack.js'

const app = new App({ outdir: 'cdk.out', analyticsReporting: false })
new KitchenStack(app, 'DonnysKitchenFoundation', { env: { region: 'ap-south-1' } })
new HostingStack(app, 'DonnysKitchenHosting', { env: { region: 'ap-south-1' }, synthesizer: new BootstraplessSynthesizer() })
app.synth()
