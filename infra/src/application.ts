import { fileURLToPath } from 'node:url'
import { Aws, CfnOutput, CfnParameter, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib'
import type { StackProps } from 'aws-cdk-lib'
import { CfnStage, CorsHttpMethod, HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2'
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers'
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import { ManagedLoginVersion, OAuthScope, UserPool, UserPoolClientIdentityProvider } from 'aws-cdk-lib/aws-cognito'
import { AttributeType, BillingMode, StreamViewType, Table } from 'aws-cdk-lib/aws-dynamodb'
import { CfnFunction, Code, FilterCriteria, FilterRule, Function, Runtime, StartingPosition } from 'aws-cdk-lib/aws-lambda'
import { Alarm, Dashboard, GraphWidget, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch'
import { DynamoEventSource, SqsDlq } from 'aws-cdk-lib/aws-lambda-event-sources'
import { Queue, QueueEncryption } from 'aws-cdk-lib/aws-sqs'
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs'
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs'
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3'
import type { Construct } from 'constructs'

export class ApplicationAssetsStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)
    const bucket = new Bucket(this, 'PrivateLambdaAssets', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    })
    new CfnOutput(this, 'AssetBucket', { value: bucket.bucketName })
  }
}

export class ApplicationStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)
    const website = new CfnParameter(this, 'WebsiteOrigin', { type: 'String', default: 'https://donnyskitchen.com' })
    const assetBucket = new CfnParameter(this, 'AssetBucket', { type: 'String' })
    const assetKey = new CfnParameter(this, 'AssetKey', { type: 'String' })
    const orderMode = new CfnParameter(this, 'OrderMode', {
      type: 'String', default: 'preview', allowedValues: ['preview', 'manual'],
    })
    const festivePreorders = new CfnParameter(this, 'FestivePreorders', {
      type: 'String', default: 'disabled', allowedValues: ['disabled', 'enabled'],
    })
    const store = new Table(this, 'ApplicationData', {
      partitionKey: { name: 'kind', type: AttributeType.STRING },
      sortKey: { name: 'id', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'expiresAt',
      stream: StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: RemovalPolicy.RETAIN,
    })
    const staff = new UserPool(this, 'Staff', {
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      deletionProtection: true,
      passwordPolicy: { minLength: 12, requireDigits: true, requireLowercase: true, requireUppercase: true, requireSymbols: true },
    })
    staff.addGroup('Admin', { groupName: 'admin' })
    staff.addGroup('Chef', { groupName: 'chef' })
    const domain = staff.addDomain('StaffSignIn', {
      cognitoDomain: { domainPrefix: 'donnys-kitchen-staff-' + Aws.ACCOUNT_ID },
      managedLoginVersion: ManagedLoginVersion.CLASSIC_HOSTED_UI,
    })
    const appClient = staff.addClient('StaffWebClient', {
      generateSecret: false,
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      accessTokenValidity: Duration.minutes(30),
      oAuth: {
        callbackUrls: [website.valueAsString + '/'],
        logoutUrls: [website.valueAsString + '/'],
        flows: { authorizationCodeGrant: true },
        scopes: [OAuthScope.OPENID],
      },
    })
    const api = new HttpApi(this, 'ApplicationApi', {
      corsPreflight: {
        allowOrigins: [website.valueAsString],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.PATCH, CorsHttpMethod.OPTIONS],
        allowHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
        maxAge: Duration.minutes(10),
      },
    })
    const apiLogs = new LogGroup(this, 'ApiLogs', { retention: RetentionDays.ONE_MONTH })
    const lambda = new NodejsFunction(this, 'ApplicationHandler', {
      entry: fileURLToPath(new URL('../../apps/api/src/app-lambda.ts', import.meta.url)),
      handler: 'handler',
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(10),
      environment: { TABLE_NAME: store.tableName, ORDER_MODE: orderMode.valueAsString, FESTIVE_PREORDERS: festivePreorders.valueAsString },
      logGroup: apiLogs,
      bundling: { externalModules: [] },
    })
    const functionResource = lambda.node.defaultChild as CfnFunction
    functionResource.addPropertyOverride('Code', { S3Bucket: assetBucket.valueAsString, S3Key: assetKey.valueAsString })
    store.grantReadWriteData(lambda)
    const integration = new HttpLambdaIntegration('ApplicationIntegration', lambda)
    const auth = new HttpJwtAuthorizer('StaffTokens', staff.userPoolProviderUrl, { jwtAudience: [appClient.userPoolClientId] })
    const publicRoutes = [
      [HttpMethod.GET, '/api/health'], [HttpMethod.GET, '/api/menu'],
      [HttpMethod.GET, '/api/menu-images/{id}/{version}'],
      [HttpMethod.GET, '/api/festive'], [HttpMethod.POST, '/api/festive/preorders'],
      [HttpMethod.POST, '/api/orders'], [HttpMethod.GET, '/api/orders/{id}'],
      [HttpMethod.POST, '/api/enquiries'], [HttpMethod.GET, '/api/options'],
      [HttpMethod.GET, '/api/quotes/{id}'], [HttpMethod.POST, '/api/quotes/{id}'],
    ] as const
    const staffRoutes = [
      [HttpMethod.GET, '/api/staff/session'], [HttpMethod.GET, '/api/staff/owner'],
      [HttpMethod.GET, '/api/staff/kitchen'], [HttpMethod.PATCH, '/api/staff/owner/menu/{id}'],
      [HttpMethod.POST, '/api/staff/owner/menu'],
      [HttpMethod.GET, '/api/staff/owner/festive'],
      [HttpMethod.PATCH, '/api/staff/owner/festive/{resource}/{id}'],
      [HttpMethod.PATCH, '/api/staff/kitchen/orders/{id}'],
      [HttpMethod.PATCH, '/api/staff/owner/orders/{id}'],
      [HttpMethod.PATCH, '/api/staff/owner/commerce/{kind}/{id}'],
    ] as const
    for (const [method, path] of publicRoutes) api.addRoutes({ path, methods: [method], integration })
    for (const [method, path] of staffRoutes) api.addRoutes({
      path, methods: [method], integration, authorizer: auth, authorizationScopes: ['openid'],
    })
    const stage = api.defaultStage?.node.defaultChild as CfnStage
    stage.defaultRouteSettings = { throttlingBurstLimit: 15, throttlingRateLimit: 5 }

    const accessLogs = new LogGroup(this, 'GatewayAccessLogs', { retention: RetentionDays.ONE_MONTH })
    stage.accessLogSettings = {
      destinationArn: accessLogs.logGroupArn,
      format: JSON.stringify({
        requestId: '$context.requestId', route: '$context.routeKey', status: '$context.status',
        latency: '$context.responseLatency',
      }),
    }
    const failures = new Queue(this, 'OrderEventFailures', {
      encryption: QueueEncryption.SQS_MANAGED, enforceSSL: true, retentionPeriod: Duration.days(14),
    })
    const consumer = new Function(this, 'OrderEventConsumer', {
      runtime: Runtime.NODEJS_22_X, handler: 'index.orderEvents',
      code: Code.fromBucketV2(Bucket.fromBucketName(this, 'EventCodeBucket', assetBucket.valueAsString), assetKey.valueAsString),
      timeout: Duration.seconds(10),
      logGroup: new LogGroup(this, 'OrderEventLogs', { retention: RetentionDays.ONE_MONTH }),
    })
    consumer.addEventSource(new DynamoEventSource(store, {
      startingPosition: StartingPosition.TRIM_HORIZON, batchSize: 25, retryAttempts: 5,
      maxRecordAge: Duration.hours(2), bisectBatchOnError: true, onFailure: new SqsDlq(failures),
      filters: [FilterCriteria.filter({ eventName: FilterRule.isEqual('INSERT'), dynamodb: { Keys: { kind: { S: ['order'] } } } }),
        FilterCriteria.filter({ eventName: FilterRule.isEqual('MODIFY'), dynamodb: { Keys: { kind: { S: ['order'] } } } })],
    }))
    const apiErrors = api.metricServerError({ period: Duration.minutes(5), statistic: 'Sum' })
    const lambdaErrors = lambda.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' })
    const eventErrors = consumer.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' })
    const eventLag = new Metric({
      namespace: 'AWS/Lambda', metricName: 'IteratorAge', dimensionsMap: { FunctionName: consumer.functionName },
      statistic: 'Maximum', period: Duration.minutes(5),
    })
    const queuedFailures = failures.metricApproximateNumberOfMessagesVisible({ period: Duration.minutes(5), statistic: 'Maximum' })
    for (const [name, metric, threshold] of [
      ['ApiServerErrors', apiErrors, 3], ['ApiLambdaErrors', lambdaErrors, 1],
      ['OrderEventErrors', eventErrors, 1], ['OrderEventLag', eventLag, 60000], ['OrderEventFailuresAlarm', queuedFailures, 1],
    ] as const) {
      new Alarm(this, name, { metric, threshold, evaluationPeriods: 1, treatMissingData: TreatMissingData.NOT_BREACHING })
    }
    const dashboard = new Dashboard(this, 'OperationsDashboard', { dashboardName: 'DonnysKitchen-Operations' })
    const orderMetrics = ['OrdersAwaitingUPI', 'PaymentsConfirmed', 'PorterLinksAttached', 'OrdersFulfilled'].map(metricName =>
      new Metric({ namespace: 'DonnysKitchen/Orders', metricName, dimensionsMap: { Environment: 'Production' }, statistic: 'Sum' }))
    dashboard.addWidgets(
      new GraphWidget({ title: 'Order activity', left: orderMetrics }),
      new GraphWidget({ title: 'API and event errors', left: [apiErrors, lambdaErrors, eventErrors, queuedFailures] }),
      new GraphWidget({ title: 'Order-event lag (ms)', left: [eventLag] }),
    )
    new CfnOutput(this, 'OperationsDashboardName', { value: dashboard.dashboardName })
    new CfnOutput(this, 'OrderFailuresQueueUrl', { value: failures.queueUrl })

    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint })
    new CfnOutput(this, 'AuthUrl', { value: domain.baseUrl() })
    new CfnOutput(this, 'ClientId', { value: appClient.userPoolClientId })
    new CfnOutput(this, 'PoolId', { value: staff.userPoolId })
  }
}
