import { Alert, Box, Button, Code, Dialog, HStack, Link, Separator, Stack, Text, Textarea } from '@chakra-ui/react';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuCopy, LuDownload, LuExternalLink } from 'react-icons/lu';
import { DialogFooter } from '../../components/ui/dialog';
import { diffHunks, gitPatch, patchFileName } from '../../lib/gitPatch';

interface Props {
  path: string;
  fileKey: string;
  before: string;
  after: string;
  editUrl: string;
  subfolderPossible: boolean;
  onBack: () => void;
}

/** Copies `text`; when the browser does not allow it, shows the text to be selected and copied by hand. */
function CopyButton({ text, label, onTried }: { text: string; label: string; onTried?: () => void }) {
  const { t } = useTranslation('parts');
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setFailed(false);
      toaster.success({ title: t('suggest.copied') });
    } catch {
      setFailed(true);
    }
    onTried?.();
  };
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void copy()}><LuCopy />{label}</Button>
      {failed && (
        <Stack gap="1" w="full">
          <Text role="alert" textStyle="sm" color="fg.error">{t('suggest.copyFailed')}</Text>
          <Textarea readOnly aria-label={label} value={text} rows={6} fontFamily="mono" textStyle="xs" onFocus={(e) => e.currentTarget.select()} />
        </Stack>
      )}
    </>
  );
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/x-patch;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const LINE_BG: Record<string, string> = { '+': 'green.subtle', '-': 'red.subtle' };

/** The changed lines; "+" and "-" mark them besides the colour. */
function DiffView({ before, after }: { before: string; after: string }) {
  const { t } = useTranslation('parts');
  const lines = diffHunks(before, after).flatMap((h) => [`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines]);
  return (
    <Box role="region" aria-label={t('suggest.changes')} tabIndex={0} overflowX="auto" borderWidth="1px" rounded="md" minW="0">
      <Box as="pre" fontFamily="mono" textStyle="xs" w="max-content" minW="full" py="2">
        {lines.map((line, i) => (
          <Box as="span" key={i} display="block" px="3" minH="1lh" bg={LINE_BG[line[0]!]} color={line[0] === '@' || line[0] === '\\' ? 'fg.muted' : undefined}>
            {line.replace(/\r$/, '')}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** What the change does to the file, and the ways to take it to git. */
export function SuggestReview({ path, fileKey, before, after, editUrl, subfolderPossible, onBack }: Props) {
  const { t } = useTranslation('parts');
  const [copiedContent, setCopiedContent] = useState(false);
  const patch = gitPatch(path, before, after);
  const fileName = patchFileName(fileKey);
  const command = `git apply -- '${fileName}'`;
  const back = <Button size="sm" variant="outline" onClick={onBack}>{t('suggest.back')}</Button>;

  if (!patch) {
    return (
      <>
        <Dialog.Body><Text>{t('suggest.noChanges')}</Text></Dialog.Body>
        <DialogFooter>{back}</DialogFooter>
      </>
    );
  }

  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <Alert.Root status="warning">
            <Alert.Indicator />
            <Alert.Content><Alert.Description>{t('suggest.notSaved')}</Alert.Description></Alert.Content>
          </Alert.Root>
          <Text textStyle="sm" fontFamily="mono" overflowWrap="anywhere">{path}</Text>
          <DiffView before={before} after={after} />
          <HStack gap="2" wrap="wrap">
            <Button size="sm" onClick={() => download(fileName, patch)}><LuDownload />{t('suggest.download')}</Button>
            <CopyButton text={patch} label={t('suggest.copyPatch')} />
          </HStack>
          <Stack gap="2">
            <Text textStyle="sm">{t('suggest.howTo')}</Text>
            <HStack gap="2" wrap="wrap">
              <Code size="md" py="1" px="2" overflowWrap="anywhere">{command}</Code>
              <CopyButton text={command} label={t('suggest.copyCommand')} />
            </HStack>
            {subfolderPossible && <Text textStyle="xs" color="fg.muted">{t('suggest.subfolder')}</Text>}
          </Stack>
          <Separator />
          <Stack gap="2" as="section" aria-label={t('suggest.manualTitle')}>
            <Text textStyle="sm" fontWeight="medium">{t('suggest.manualTitle')}</Text>
            <Text textStyle="xs" color="fg.muted">{t('suggest.manualWarning')}</Text>
            {/* Two steps: a copy that has finished, then a link of the user's own click, which no popup blocker stops. */}
            <HStack gap="3" wrap="wrap">
              <CopyButton text={after} label={t('suggest.copyContent')} onTried={() => setCopiedContent(true)} />
              {copiedContent && (
                <Link href={editUrl} target="_blank" rel="noopener noreferrer" textStyle="sm">{t('suggest.openGithub')}<LuExternalLink /></Link>
              )}
            </HStack>
          </Stack>
        </Stack>
      </Dialog.Body>
      <DialogFooter>{back}</DialogFooter>
    </>
  );
}
