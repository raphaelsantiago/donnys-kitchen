import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb'
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'

export type RecordKey = { kind: string; id: string }
type Entry = RecordKey & { value: unknown; revision: number; expiresAt?: number }
export type Write = RecordKey & { value: unknown; revision?: number; expiresAt?: number; checkOnly?: boolean }

export interface Store {
  get<T>(key: RecordKey): Promise<{ value: T; revision: number } | undefined>
  list<T>(kind: string): Promise<T[]>
  write(entries: Write[]): Promise<boolean>
}

export function dynamoStore(table: string): Store {
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
    marshallOptions: { removeUndefinedValues: true },
  })
  return {
    async get<T>(key: RecordKey) {
      const result = await client.send(new GetCommand({ TableName: table, Key: key, ConsistentRead: true }))
      const item = result.Item as Entry | undefined
      return item && { value: item.value as T, revision: item.revision }
    },
    async list<T>(kind: string) {
      const values: T[] = []
      let cursor: Record<string, unknown> | undefined
      do {
        const result = await client.send(new QueryCommand({
          TableName: table, KeyConditionExpression: '#kind = :kind', ExpressionAttributeNames: { '#kind': 'kind' },
          ExpressionAttributeValues: { ':kind': kind }, ConsistentRead: true, ExclusiveStartKey: cursor,
        }))
        values.push(...(result.Items ?? []).map(item => item.value as T))
        cursor = result.LastEvaluatedKey
      } while (cursor)
      return values
    },
    async write(entries) {
      const TransactItems: TransactWriteCommandInput['TransactItems'] = entries.map(({ checkOnly, ...entry }) => checkOnly ? ({
        ConditionCheck: {
          TableName: table, Key: { kind: entry.kind, id: entry.id },
          ConditionExpression: 'revision = :revision',
          ExpressionAttributeValues: { ':revision': entry.revision },
        },
      }) : ({
        Put: {
          TableName: table,
          Item: { ...entry, revision: (entry.revision ?? 0) + 1 },
          ConditionExpression: entry.revision === undefined ? 'attribute_not_exists(id)' : 'revision = :revision',
          ExpressionAttributeValues: entry.revision === undefined ? undefined : { ':revision': entry.revision },
        },
      }))
      try {
        await client.send(new TransactWriteCommand({ TransactItems }))
        return true
      } catch (error) {
        if (error instanceof Error && error.name === 'TransactionCanceledException' &&
          'CancellationReasons' in error && Array.isArray(error.CancellationReasons) &&
          error.CancellationReasons.some(reason => reason.Code === 'ConditionalCheckFailed')) return false
        throw error
      }
    },
  }
}
