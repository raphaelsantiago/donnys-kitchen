import { App, BootstraplessSynthesizer, DefaultStackSynthesizer } from 'aws-cdk-lib'
import { ApplicationAssetsStack, ApplicationStack } from './application.js'
import { HostingStack } from './hosting.js'
import { KitchenStack } from './stack.js'

const app = new App({ outdir: 'cdk.out', analyticsReporting: false })
new KitchenStack(app, 'DonnysKitchenFoundation', { env: { region: 'ap-south-1' } })
new HostingStack(app, 'DonnysKitchenHosting', { env: { region: 'ap-south-1' }, synthesizer: new BootstraplessSynthesizer() })
new ApplicationAssetsStack(app, 'DonnysKitchenApplicationAssets', {
  env: { region: 'ap-south-1' }, synthesizer: new BootstraplessSynthesizer(),
})
new ApplicationStack(app, 'DonnysKitchenApplication', {
  env: { region: 'ap-south-1' }, synthesizer: new DefaultStackSynthesizer({ generateBootstrapVersionRule: false }),
})
app.synth()
