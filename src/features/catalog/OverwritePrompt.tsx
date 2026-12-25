import { Alert, Button, Group } from '@chakra-ui/react';

/** Asks before values that were found replace what is already filled in. */
export function OverwritePrompt({ message, overwrite, keep, onOverwrite, onKeep }: {
  message: string; overwrite: string; keep: string; onOverwrite: () => void; onKeep: () => void;
}) {
  return (
    <Alert.Root status="info" role="status">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description>{message}</Alert.Description>
        <Group mt="2">
          <Button size="sm" type="button" onClick={onOverwrite}>{overwrite}</Button>
          <Button size="sm" type="button" variant="outline" onClick={onKeep}>{keep}</Button>
        </Group>
      </Alert.Content>
    </Alert.Root>
  );
}
