import { BoosterConfig } from '@boostercloud/framework-types'
import {
  buildAppPrefix,
  createDomainNameLabel,
  createFunctionResourceGroupName,
  createResourceGroupName,
  createStreamFunctionResourceGroupName,
  readProjectConfig,
  toTerraformName,
} from '../helper/utils'
import { TerraformStack } from 'cdktn'
import { TerraformServicePlan } from './terraform-service-plan'
import { TerraformResourceGroup } from './terraform-resource-group'
import { TerraformStorageAccount } from './terraform-storage-account'
import { TerraformFunctionApp } from './terraform-function-app'
import { TerraformCosmosdbSqlDatabase } from './terraform-cosmosdb-sql-database'
import { TerraformContainers } from './terraform-containers'
import { TerraformCosmosdbDatabase } from './terraform-cosmosdb-database'
import { TerraformApplicationGateway } from './gateway/terraform-application-gateway'
import { TerraformWebPubsub } from './terraform-web-pubsub'
import { ApplicationSynthStack, StackNames } from '../types/application-synth-stack'
import { AzurermProvider, AzurermProviderFeatures } from '@cdktn/provider-azurerm/lib/provider'
import { TerraformOutputs } from './terraform-outputs'
import { TerraformWebPubsubHub } from './terraform-web-pubsub-hub'
import { TerraformEventHubNamespace } from './terraform-event-hub-namespace'
import { TerraformEventHub } from './terraform-event-hub'
import {
  storageAccount,
  windowsFunctionApp,
  dataAzurermUserAssignedIdentity,
  cosmosdbSqlRoleAssignment,
} from '@cdktn/provider-azurerm'
import { TerraformNetworkSecurityGroup } from './gateway/terraform-network-security-group'
import { TerraformVirtualNetwork } from './gateway/terraform-virtual-network'
import { TerraformPublicIp } from './gateway/terraform-public-ip'
import { TerraformPublicIpData } from './gateway/terraform-public-ip-data'
import { TerraformSubnet } from './gateway/terraform-subnet'
import { TerraformSubnetSecurity } from './gateway/terraform-subnet-security'
import { BASIC_SERVICE_PLAN } from '../constants'
import { TerraformFunctionAppSettings } from './terraform-function-app-settings'
import { configuration } from '../helper/params'
import { resolveCosmosAuth } from '../helper/cosmos-auth-config'

export class ApplicationSynth {
  readonly config: BoosterConfig
  readonly stackNames: StackNames

  readonly CONSUMPTION_PLAN = {
    skuName: 'Y1',
    workerCount: 1,
  }

  readonly BASIC_PLAN = {
    skuName: 'B1',
    workerCount: 2,
  }

  public constructor(terraformStack: TerraformStack) {
    this.config = readProjectConfig(process.cwd())
    const azurermProvider = new AzurermProvider(terraformStack, 'azureFeature', {
      features: [{} as AzurermProviderFeatures],
      subscriptionId: configuration.subscriptionId,
      resourceProviderRegistrations: 'legacy', // azurerm 5.x defaults to 'none', which breaks deploys to fresh subscriptions
    })
    const appPrefix = buildAppPrefix(this.config)
    const resourceGroupName = createResourceGroupName(this.config.appName, this.config.environmentName)
    const functionAppName = createFunctionResourceGroupName(resourceGroupName)
    const streamFunctionAppName = createStreamFunctionResourceGroupName(resourceGroupName)
    const domainNameLabel = createDomainNameLabel(resourceGroupName)
    this.stackNames = {
      appPrefix: appPrefix,
      terraformStack: terraformStack,
      azureProvider: azurermProvider,
      resourceGroupName: resourceGroupName,
      functionAppName: functionAppName,
      streamFunctionAppName: streamFunctionAppName,
      domainNameLabel: domainNameLabel,
      eventHubName: this.config.resourceNames.streamTopic,
      webPubSubHubName: 'booster',
    }
  }

  public synth(zipFile?: string): ApplicationSynthStack {
    const resourceGroup = TerraformResourceGroup.build(this.stackNames)
    const stack: ApplicationSynthStack = { ...this.stackNames, resourceGroup: resourceGroup }

    stack.networkSecurityGroup = TerraformNetworkSecurityGroup.build(
      stack,
      toTerraformName(this.stackNames.appPrefix, 'sg'),
      `${this.stackNames.resourceGroupName}rjsg`
    )
    stack.virtualNetwork = TerraformVirtualNetwork.build(stack)
    stack.subnet = TerraformSubnet.build(stack)
    stack.subnetNetworkSecurityGroupAssociation = TerraformSubnetSecurity.build(stack)
    stack.publicIP = TerraformPublicIp.build(stack, 'pip')
    stack.appGateway = TerraformApplicationGateway.build(stack)
    stack.publicIPData = TerraformPublicIpData.build(stack)

    stack.cosmosdbDatabase = TerraformCosmosdbDatabase.build(stack)
    const cosmosAuth = resolveCosmosAuth(this.config)
    stack.cosmosManagedIdentityEnabled = cosmosAuth.mode === 'managedIdentity'
    if (cosmosAuth.identity?.type === 'userAssigned') {
      stack.cosmosUserAssignedIdentity = new dataAzurermUserAssignedIdentity.DataAzurermUserAssignedIdentity(
        stack.terraformStack,
        'cosmosUserAssignedIdentity',
        {
          name: cosmosAuth.identity.name,
          resourceGroupName: cosmosAuth.identity.resourceGroupName,
          provider: stack.azureProvider,
        }
      )
    }
    stack.cosmosdbSqlDatabase = TerraformCosmosdbSqlDatabase.build(stack, this.config)
    stack.containers = TerraformContainers.build(stack, this.config)
    this.buildEventHub(stack)
    this.buildWebPubSub(stack)
    if (BASIC_SERVICE_PLAN === 'true') {
      stack.applicationServicePlan = TerraformServicePlan.build(
        stack,
        'psp',
        this.BASIC_PLAN.skuName,
        this.BASIC_PLAN.workerCount
      )
    } else {
      stack.applicationServicePlan = TerraformServicePlan.build(
        stack,
        'psp',
        this.CONSUMPTION_PLAN.skuName,
        this.CONSUMPTION_PLAN.workerCount
      )
    }
    stack.storageAccount = TerraformStorageAccount.build(stack, 'sp')
    stack.functionApp = this.buildDefaultFunctionApp(stack, zipFile)
    if (cosmosAuth.mode === 'managedIdentity') this.buildCosmosRoleAssignments(stack)
    this.buildWebPubSubHub(stack)
    TerraformOutputs.build(stack)

    return stack
  }

  private buildDefaultFunctionApp(
    stack: ApplicationSynthStack,
    zipFile?: string
  ): windowsFunctionApp.WindowsFunctionApp {
    return TerraformFunctionApp.build(
      stack,
      stack.applicationServicePlan!,
      stack.storageAccount!,
      'func',
      stack.functionAppName,
      zipFile,
      undefined,
      stack.cosmosManagedIdentityEnabled
    )
  }

  private buildCosmosRoleAssignments(stack: ApplicationSynthStack): void {
    if (!stack.cosmosdbDatabase || !stack.cosmosdbSqlDatabase) throw new Error('Undefined Cosmos resources')
    const principals = stack.cosmosUserAssignedIdentity
      ? [stack.cosmosUserAssignedIdentity.principalId]
      : [stack.functionApp?.identity.principalId, stack.eventConsumerFunctionApp?.identity.principalId].filter(
          (principal): principal is string => !!principal
        )
    stack.cosmosRoleAssignments = principals.map(
      (principalId, index) =>
        new cosmosdbSqlRoleAssignment.CosmosdbSqlRoleAssignment(stack.terraformStack, `cosmosRoleAssignment${index}`, {
          accountName: stack.cosmosdbDatabase!.name,
          resourceGroupName: stack.cosmosdbDatabase!.resourceGroupName,
          principalId,
          roleDefinitionId: `${stack.cosmosdbDatabase!.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002`,
          scope: stack.cosmosdbDatabase!.id,
          provider: stack.azureProvider,
        })
    )
  }

  private buildEventHub(stack: ApplicationSynthStack): void {
    if (this.config.eventStreamConfiguration.enabled) {
      stack.eventHubNamespace = TerraformEventHubNamespace.build(stack)
      stack.eventHub = TerraformEventHub.build(stack, this.config)
      const instanceCount = this.config.eventStreamConfiguration.parameters?.partitionCount ?? '3'
      stack.eventConsumerServicePlan = TerraformServicePlan.build(stack, 'psc', 'B1', instanceCount)
      stack.eventConsumerStorageAccount = TerraformStorageAccount.build(stack, 'sc')
      stack.eventConsumerFunctionApp = TerraformFunctionApp.build(
        stack,
        stack.eventConsumerServicePlan,
        stack.eventConsumerStorageAccount,
        'fhub',
        stack.streamFunctionAppName,
        undefined,
        this.buildDefaultAppSettings(stack, stack.eventConsumerStorageAccount, 'fhub'),
        stack.cosmosManagedIdentityEnabled
      )
      if (!stack.containers) {
        stack.containers = []
      }
      stack.containers.push(TerraformContainers.createDedupEventsContainer(stack, this.config))
    }
  }

  private buildWebPubSub(stack: ApplicationSynthStack): void {
    if (this.config.enableSubscriptions) {
      stack.webPubSub = TerraformWebPubsub.build(stack)
    }
  }

  private buildWebPubSubHub(stack: ApplicationSynthStack) {
    if (stack.webPubSub && stack.functionApp && stack.resourceGroup) {
      // Create the hub with a placeholder key
      // The actual key will be set after deployZip in index.ts
      stack.webPubSubHub = TerraformWebPubsubHub.build(stack)
    }
  }

  public buildDefaultAppSettings(
    stack: ApplicationSynthStack,
    storageAccount: storageAccount.StorageAccount,
    suffixName: string
  ) {
    return TerraformFunctionAppSettings.build(stack, this.config, storageAccount!, suffixName)
  }
}
