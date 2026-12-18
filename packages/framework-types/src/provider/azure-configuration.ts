export const DEFAULT_CHUNK_SIZE = 100

export type CosmosAuthentication =
  | {
      /**
       * @deprecated Access-key (connection string) authentication for Cosmos DB is deprecated. Use
       * `{ type: 'managedIdentity' }`. It remains supported for migration and emulator use; no removal date is set.
       */
      type: 'connectionString'
    }
  | {
      type: 'managedIdentity'
      identity?:
        | { type: 'systemAssigned' }
        | { type: 'userAssigned'; name: string; resourceGroupName: string }
    }

export interface AzureConfiguration {
  enableEventBatching: boolean
  cosmos: {
    // Maximum number of operations in a single batch (default 100)
    batchSize: number
    authentication?: CosmosAuthentication

    requestOptions?: {
      // Override consistency level for specific operations
      consistencyLevel?: 'Strong' | 'BoundedStaleness' | 'Session' | 'Eventual' | 'ConsistentPrefix'

      // Enable/disable RU/minute usage when RU/second is exhausted
      disableRUPerMinuteUsage?: boolean

      // Specify indexing directives
      indexingDirective?: 'Include' | 'Exclude'
    }
  }
}
