import { fileURLToPath } from 'node:url'
import { Aws, CfnOutput, CfnParameter, Duration, RemovalPolicy, Stack } from 'aws-cdk-lib'
import type { StackProps } from 'aws-cdk-lib'
import { CfnStage, CorsHttpMethod, HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2'
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers'
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import { ManagedLoginVersion, OAuthScope, UserPool, UserPoolClientIdentityProvider } from 'aws-cdk-lib/aws-cognito'
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb'
import { CfnFunction, Runtime } from 'aws-cdk-lib/aws-lambda'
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
    const store = new Table(this, 'ApplicationData', {
      partitionKey: { name: 'kind', type: AttributeType.STRING },
      sortKey: { name: 'id', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'expiresAt',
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
    const lambda = new NodejsFunction(this, 'ApplicationHandler', {
      entry: fileURLToPath(new URL('../../apps/api/src/app-lambda.ts', import.meta.url)),
      handler: 'handler',
      runtime: Runtime.NODEJS_22_X,
      timeout: Duration.seconds(10),
      environment: { TABLE_NAME: store.tableName },
      logGroup: new LogGroup(this, 'ApiLogs', { retention: RetentionDays.ONE_MONTH }),
      bundling: { externalModules: [] },
    })
    const functionResource = lambda.node.defaultChild as CfnFunction
    functionResource.addPropertyOverride('Code', { S3Bucket: assetBucket.valueAsString, S3Key: assetKey.valueAsString })
    store.grantReadWriteData(lambda)
    const integration = new HttpLambdaIntegration('ApplicationIntegration', lambda)
    const auth = new HttpJwtAuthorizer('StaffTokens', staff.userPoolProviderUrl, { jwtAudience: [appClient.userPoolClientId] })
    const publicRoutes = [
      [HttpMethod.GET, '/api/health'], [HttpMethod.GET, '/api/menu'],
      [HttpMethod.POST, '/api/orders'], [HttpMethod.GET, '/api/orders/{id}'],
      [HttpMethod.POST, '/api/enquiries'], [HttpMethod.GET, '/api/options'],
      [HttpMethod.GET, '/api/quotes/{id}'], [HttpMethod.POST, '/api/quotes/{id}'],
    ] as const
    const staffRoutes = [
      [HttpMethod.GET, '/api/staff/session'], [HttpMethod.GET, '/api/staff/owner'],
      [HttpMethod.GET, '/api/staff/kitchen'], [HttpMethod.PATCH, '/api/staff/owner/menu/{id}'],
      [HttpMethod.PATCH, '/api/staff/kitchen/orders/{id}'],
      [HttpMethod.PATCH, '/api/staff/owner/commerce/{kind}/{id}'],
    ] as const
    for (const [method, path] of publicRoutes) api.addRoutes({ path, methods: [method], integration })
    for (const [method, path] of staffRoutes) api.addRoutes({
      path, methods: [method], integration, authorizer: auth, authorizationScopes: ['openid'],
    })
    const stage = api.defaultStage?.node.defaultChild as CfnStage
    stage.defaultRouteSettings = { throttlingBurstLimit: 15, throttlingRateLimit: 5 }

    new CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint })
    new CfnOutput(this, 'AuthUrl', { value: domain.baseUrl() })
    new CfnOutput(this, 'ClientId', { value: appClient.userPoolClientId })
    new CfnOutput(this, 'PoolId', { value: staff.userPoolId })
  }
}
