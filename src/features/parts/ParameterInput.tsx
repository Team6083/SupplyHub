import { HStack, Input } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import type { ParameterTemplate, Unit } from '../../api/partbook/generated/model';
import { FormField } from '../../components/ui/field';
import { SelectField } from '../../components/ui/select';
import { compatibleUnits } from '../catalog/reference';
import type { ParamInput } from './partForm';

interface Props {
  template: ParameterTemplate;
  units: readonly Unit[];
  value: ParamInput;
  onChange: (value: ParamInput) => void;
  /** Shown while the field is empty, e.g. the value inherited from the template part. */
  placeholder?: string;
  required?: boolean;
  errorText?: string;
  disabled?: boolean;
  /** Replaces the template's name as the field's label. */
  label?: string;
}

/**
 * The input for one parameter value, by the template's type: text, a number (typed as written, with the unit of the
 * template's category), one of the choices, or true/false. Values and units are strings and are never converted.
 */
export function ParameterInput({ template, units, value, onChange, placeholder, required, errorText, disabled, label }: Props) {
  const { t } = useTranslation('parts');
  const name = label ?? template.name;
  const common = { required, errorText, disabled };

  if (template.type === 'choice') {
    return (
      <SelectField
        {...common} label={name} value={value.value} onChange={(v) => onChange({ ...value, value: v })}
        placeholder={placeholder ?? ''} options={template.choices}
      />
    );
  }
  if (template.type === 'boolean') {
    return (
      <SelectField
        {...common} label={name} value={value.value} onChange={(v) => onChange({ ...value, value: v })}
        placeholder={placeholder ?? ''} options={[{ value: 'true', label: t('boolean.true') }, { value: 'false', label: t('boolean.false') }]}
      />
    );
  }
  const unitOptions = template.type === 'number' && template.unit ? compatibleUnits(units, template.unit) : [];
  return (
    <HStack align="end" gap="2">
      <FormField {...common} label={name} flex="1">
        <Input
          value={value.value}
          maxLength={template.type === 'number' ? 64 : 200}
          placeholder={placeholder}
          inputMode={template.type === 'number' ? 'text' : undefined}
          onChange={(e) => onChange({ ...value, value: e.currentTarget.value })}
        />
      </FormField>
      {unitOptions.length > 0 && (
        <SelectField
          aria-label={t('unitOf', { name })} value={value.unit || template.unit || ''} onChange={(v) => onChange({ ...value, unit: v })}
          disabled={disabled} options={unitOptions.map((u) => u.symbol)}
        />
      )}
    </HStack>
  );
}
