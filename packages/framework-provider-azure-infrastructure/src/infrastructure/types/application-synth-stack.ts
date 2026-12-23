import {
  apiManagementApi,
  applicationGateway,
  cosmosdbAccount,
  cosmosdbSqlContainer,
  cosmosdbSqlDatabase,
  dataAzurermFunctionAppHostKeys,
  dataAzurermPublicIp,
  eventhub,
  eventhubNamespace,
  networkSecurityGroup,
  publicIp,
  resourceGroup,
  servicePlan,
  storageAccount,
  virtualNetwork,
  webPubsub,
  subnet,
  subnetNetworkSecurityGroupAssociation,
  webPubsubHub,
  windowsFunctionApp,
} from '@cdktn/provider-azurerm'
import { Resource } from '@cdktn/provider-null/lib/resource'
import { TerraformResource, TerraformStack } from 'cdktn'
import { FunctionDefinition } from './functionDefinition'
import { AzurermProvider } from '@cdktn/provider-azurerm/lib/provider'

export interface StackNames {
  appPrefix: string
  terraformStack: TerraformStack
  azureProvider: AzurermProvider
  resourceGroupName: string
  functionAppName: string
  streamFunctionAppName: string
  domainNameLabel: string
  eventHubName: string
  webPubSubHubName: string
}

export interface ApplicationSynthStack extends StackNames {
  resourceGroup: resourceGroup.ResourceGroup
  applicationServicePlan?: servicePlan.ServicePlan
  storageAccount?: storageAccount.StorageAccount
  functionApp?: windowsFunctionApp.WindowsFunctionApp
  eventConsumerServicePlan?: servicePlan.ServicePlan
  eventConsumerStorageAccount?: storageAccount.StorageAccount
  eventConsumerFunctionApp?: windowsFunctionApp.WindowsFunctionApp
  dataFunctionAppHostKeys?: dataAzurermFunctionAppHostKeys.DataAzurermFunctionAppHostKeys
  appGateway?: applicationGateway.ApplicationGateway
  networkSecurityGroup?: networkSecurityGroup.NetworkSecurityGroup
  subnet?: subnet.Subnet
  subnetNetworkSecurityGroupAssociation?: subnetNetworkSecurityGroupAssociation.SubnetNetworkSecurityGroupAssociation
  virtualNetwork?: virtualNetwork.VirtualNetwork
  publicIP?: publicIp.PublicIp
  publicIPData?: dataAzurermPublicIp.DataAzurermPublicIp
  apiManagementApi?: apiManagementApi.ApiManagementApi
  cosmosdbDatabase?: cosmosdbAccount.CosmosdbAccount
  cosmosdbSqlDatabase?: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  cosmosUserAssignedIdentity?: import('@cdktn/provider-azurerm').dataAzurermUserAssignedIdentity.DataAzurermUserAssignedIdentity
  cosmosManagedIdentityEnabled?: boolean
  cosmosRoleAssignments?: Array<import('@cdktn/provider-azurerm').cosmosdbSqlRoleAssignment.CosmosdbSqlRoleAssignment>
  containers?: Array<cosmosdbSqlContainer.CosmosdbSqlContainer>
  webPubSub?: webPubsub.WebPubsub
  webPubSubHub?: webPubsubHub.WebPubsubHub
  webPubSubHubUpdater?: Resource
  functionDefinitions?: Array<FunctionDefinition>
  consumerFunctionDefinitions?: Array<FunctionDefinition>
  eventHubNamespace?: eventhubNamespace.EventhubNamespace
  eventHub?: eventhub.Eventhub
  rocketStack?: Array<TerraformResource>
}
