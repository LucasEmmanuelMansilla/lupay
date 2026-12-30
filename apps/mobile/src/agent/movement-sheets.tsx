import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { FlatList, ScrollView } from 'react-native';
import { useApi } from '../api/api-context';
import { createQueries } from '../api/queries';
import { BlockView } from '../blocks/block-view';
import { MovementDetail, MovementRow } from '../blocks/movements';
import { Button } from '../ui/command';
import { Notice } from '../ui/notice';
import { Sheet } from '../ui/sheet';

type Props = { readonly onClose: () => void };

function Failed({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <Notice
      icon="alert"
      tone="warning"
      title="No pudimos ver tus movimientos"
      command={<Button variant="tonal" title="Pedir de nuevo" onPress={onRetry} />}
    />
  );
}

export function MovementSheet({ id, onClose }: Props & { readonly id: string }) {
  const { data, isError, refetch, dataUpdatedAt } = useQuery(createQueries(useApi()).movement(id));
  return (
    <Sheet title="Movimiento" onClose={onClose}>
      <ScrollView>
        {data ? (
          <MovementDetail
            block={{
              schemaVersion: 1,
              id,
              type: 'movement_detail',
              asOf: new Date(dataUpdatedAt).toISOString(),
              data: { movement: data },
            }}
          />
        ) : isError ? (
          <Failed
            onRetry={() => {
              void refetch();
            }}
          />
        ) : (
          <BlockView status="loading" type="movement_detail" />
        )}
      </ScrollView>
    </Sheet>
  );
}

/** The older movements, as many as there are, without filling the conversation with them. */
export function OlderMovementsSheet({ cursor, onClose }: Props & { readonly cursor: string }) {
  const query = useInfiniteQuery(createQueries(useApi()).movementsBefore(cursor));
  const { data, isError, isFetching, hasNextPage, fetchNextPage } = query;
  const retry = () => {
    void (data ? fetchNextPage() : query.refetch());
  };
  return (
    <Sheet title="Movimientos anteriores" onClose={onClose}>
      <FlatList
        data={data?.pages.flatMap(({ movements }) => movements) ?? []}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => <MovementRow movement={item} />}
        onEndReached={() => {
          if (hasNextPage && !isFetching && !isError) {
            void fetchNextPage();
          }
        }}
        ListFooterComponent={
          isError ? (
            <Failed onRetry={retry} />
          ) : isFetching ? (
            <BlockView status="loading" type="movement_list" />
          ) : undefined
        }
      />
    </Sheet>
  );
}
