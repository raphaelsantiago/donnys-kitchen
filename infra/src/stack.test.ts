import { test } from 'node:test'
import { App } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { KitchenStack } from './stack.js'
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
