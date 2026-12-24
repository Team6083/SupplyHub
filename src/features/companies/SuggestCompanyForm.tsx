import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { Company } from '../../api/partbook/generated/model';
import { SuggestEditor } from '../catalog/SuggestEditor';
import { SuggestLoader, type Read } from '../catalog/SuggestLoader';
import type { SuggestTarget } from '../catalog/suggestTarget';
import { CompanyFields } from './CompanyFields';
import { companyDiffers, companyFileValues, editCompanyFile, readCompanyFile, suggestedCompany, type FileCompany } from './companyFile';
import { companySchema } from './companyForm';

interface Props {
  company: Company;
  target: SuggestTarget;
}

/** The form of a company, filled from its file. */
export default function SuggestCompanyForm({ company, target }: Props) {
  const { key } = target.managedBy;
  const read = useCallback((text: string): Read<FileCompany> => {
    const record = readCompanyFile(text);
    return record.key === key ? { record } : { problem: 'wrongKey' };
  }, [key]);
  return (
    <SuggestLoader target={target} read={read}>
      {(current, text) => <Editor company={company} target={target} current={current} text={text} />}
    </SuggestLoader>
  );
}

function Editor({ company, target, current, text }: Props & { current: FileCompany; text: string }) {
  const form = useForm({ resolver: zodResolver(companySchema), defaultValues: companyFileValues(current) });
  const [stale] = useState(() => companyDiffers(current, company));
  return (
    <SuggestEditor target={target} text={text} form={form} stale={stale} edit={(values) => editCompanyFile(text, suggestedCompany(current, values))}>
      <CompanyFields form={form} />
    </SuggestEditor>
  );
}
