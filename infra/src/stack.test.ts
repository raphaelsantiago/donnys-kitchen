import { test } from 'node:test'
import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { KitchenStack } from './stack.js'
import { ApplicationStack } from './application.js'
import { HostingStack } from './hosting.js'

test('cloud foundation uses a private origin and exposes only the read-only API', () => {
  const template = Template.fromStack(new KitchenStack(new App(), 'TestKitchen'))
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true,
    },
  })
  template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1)
  template.resourceCountIs('AWS::ApiGatewayV2::Route', 2)
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'GET /api/menu' })
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'GET /api/health' })
  template.hasResourceProperties('AWS::Cognito::UserPool', {
    AdminCreateUserConfig: Match.objectLike({ AllowAdminCreateUserOnly: true }),
  })
  template.hasResourceProperties('AWS::DynamoDB::Table', {
    PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
  })
  template.hasResourceProperties('AWS::SQS::Queue', { RedrivePolicy: Match.objectLike({ maxReceiveCount: 5 }) })
})

test('review hosting serves a private bucket without a public application API', () => {
  const template = Template.fromStack(new HostingStack(new App(), 'TestHosting'))
  template.resourceCountIs('AWS::CloudFront::OriginAccessControl', 1)
  template.resourceCountIs('AWS::CloudFront::Function', 1)
  template.resourceCountIs('AWS::ApiGatewayV2::Api', 0)
  template.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: {
      BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true,
    },
  })
  template.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({
      DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
    }),
  })
})

test('application gateway applies JWT authentication only to staff endpoints', () => {
  const template = Template.fromStack(new ApplicationStack(new App(), 'TestApplication'))
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
    RouteKey: 'GET /api/menu', AuthorizationType: 'NONE',
  })
  for (const route of ['GET /api/staff/owner', 'GET /api/staff/kitchen', 'PATCH /api/staff/owner/menu/{id}']) {
    template.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: route, AuthorizationType: 'JWT', AuthorizationScopes: ['openid'],
    })
  }
  template.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'admin' })
  template.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'chef' })
})

test('production order events have a retry destination, alarms, and operational dashboard', () => {
  const template = Template.fromStack(new ApplicationStack(new App(), 'TestMonitoring'))
  template.hasResourceProperties('AWS::DynamoDB::Table', {
    StreamSpecification: { StreamViewType: 'NEW_AND_OLD_IMAGES' },
  })
  template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    BisectBatchOnFunctionError: true, MaximumRetryAttempts: 5,
    DestinationConfig: { OnFailure: { Destination: Match.anyValue() } },
  })
  template.hasResourceProperties('AWS::SQS::Queue', { SqsManagedSseEnabled: true })
  template.resourceCountIs('AWS::CloudWatch::Alarm', 5)
  template.resourceCountIs('AWS::CloudWatch::Dashboard', 1)
})
