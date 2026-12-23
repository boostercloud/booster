import { cosmosdbSqlRoleAssignment } from '@cdktn/provider-azurerm'
import { ApplicationSynthStack } from '../types/application-synth-stack'

/** Cosmos DB Built-in Data Contributor: data-plane read/write on items, plus metadata reads. */
export const COSMOS_DATA_CONTRIBUTOR_ROLE_ID = '00000000-0000-0000-0000-000000000002'

export class TerraformCosmosRoleAssignments {
  /**
   * Grants the Cosmos data-plane role to every identity that runs Booster code: the user-assigned identity when
   * one is configured, otherwise the system-assigned identity of each function app (main and event consumer).
   */
  static build(stack: ApplicationSynthStack): Array<cosmosdbSqlRoleAssignment.CosmosdbSqlRoleAssignment> {
    const account = stack.cosmosdbDatabase
    if (!account) throw new Error('Undefined cosmosdbDatabase resource')
    const database = stack.cosmosdbSqlDatabase
    if (!database) throw new Error('Undefined cosmosdbSqlDatabase resource')
    const principals = stack.cosmosUserAssignedIdentity
      ? [stack.cosmosUserAssignedIdentity.principalId]
      : [stack.functionApp, stack.eventConsumerFunctionApp]
          .filter((functionApp) => functionApp !== undefined)
          .map((functionApp) => functionApp!.identity.principalId)
    return principals.map(
      (principalId, index) =>
        new cosmosdbSqlRoleAssignment.CosmosdbSqlRoleAssignment(stack.terraformStack, `cosmosRoleAssignment${index}`, {
          accountName: account.name,
          resourceGroupName: account.resourceGroupName,
          principalId,
          roleDefinitionId: `${account.id}/sqlRoleDefinitions/${COSMOS_DATA_CONTRIBUTOR_ROLE_ID}`,
          scope: `${account.id}/dbs/${database.name}`,
          provider: stack.azureProvider,
        })
    )
  }
}
