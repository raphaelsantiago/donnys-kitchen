import { Aws, CfnCondition, CfnOutput, CfnParameter, Fn, RemovalPolicy, Stack } from 'aws-cdk-lib'
import type { StackProps } from 'aws-cdk-lib'
import {
  CachePolicy, CfnDistribution, Distribution, Function, FunctionCode, FunctionEventType,
  FunctionRuntime, ResponseHeadersPolicy, ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront'
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins'
import { CfnRecordSet } from 'aws-cdk-lib/aws-route53'
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3'
import type { Construct } from 'constructs'

export class HostingStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)
    const domain = new CfnParameter(this, 'DomainName', { type: 'String', default: '' })
    const zone = new CfnParameter(this, 'HostedZoneId', { type: 'String', default: '' })
    const certificate = new CfnParameter(this, 'CertificateArn', { type: 'String', default: '' })
    const useDomain = new CfnCondition(this, 'UseCustomDomain', {
      expression: Fn.conditionAnd(...[domain, zone, certificate].map(parameter =>
        Fn.conditionNot(Fn.conditionEquals(parameter.valueAsString, '')))),
    })
    const bucket = new Bucket(this, 'ReviewSite', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.RETAIN,
    })
    const routes = new Function(this, 'ReviewRoutes', {
      runtime: FunctionRuntime.JS_2_0,
      code: FunctionCode.fromInline(`
        function handler(event) {
          var request = event.request;
          if (['/', '/admin', '/admin/', '/kitchen', '/kitchen/'].indexOf(request.uri) !== -1) {
            request.uri = '/index.html';
          }
          return request;
        }
      `),
    })
    const origin = S3BucketOrigin.withOriginAccessControl(bucket)
    const distribution = new Distribution(this, 'ReviewDistribution', {
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [{ eventType: FunctionEventType.VIEWER_REQUEST, function: routes }],
      },
      additionalBehaviors: {
        'assets/*': {
          origin,
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    })

    const resource = distribution.node.defaultChild as CfnDistribution
    resource.addPropertyOverride('DistributionConfig.Aliases', Fn.conditionIf(
      useDomain.logicalId, [domain.valueAsString], Aws.NO_VALUE,
    ))
    resource.addPropertyOverride('DistributionConfig.ViewerCertificate', Fn.conditionIf(
      useDomain.logicalId,
      {
        AcmCertificateArn: certificate.valueAsString,
        SslSupportMethod: 'sni-only',
        MinimumProtocolVersion: 'TLSv1.2_2021',
      },
      { CloudFrontDefaultCertificate: true },
    ))
    for (const type of ['A', 'AAAA']) {
      const alias = new CfnRecordSet(this, 'DomainAlias' + type, {
        hostedZoneId: zone.valueAsString,
        name: domain.valueAsString,
        type,
        aliasTarget: {
          dnsName: distribution.distributionDomainName,
          hostedZoneId: 'Z2FDTNDATAQYW2',
          evaluateTargetHealth: false,
        },
      })
      alias.cfnOptions.condition = useDomain
    }

    new CfnOutput(this, 'BucketName', { value: bucket.bucketName })
    new CfnOutput(this, 'DemoUrl', { value: 'https://' + distribution.distributionDomainName })
    new CfnOutput(this, 'CustomDomainUrl', { value: 'https://' + domain.valueAsString, condition: useDomain })
  }
}
