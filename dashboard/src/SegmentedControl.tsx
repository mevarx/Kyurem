import { useId } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { RadioGroup } from 'radix-ui';

interface SegmentedControlProps<Option extends string> {
  label: string;
  options: ReadonlyArray<readonly [Option, string, string?]>;
  value: Option;
  onChange: (value: Option) => void;
}

export function SegmentedControl<Option extends string>({ label, options, value, onChange }: SegmentedControlProps<Option>) {
  const id = useId();
  return (
    <LayoutGroup id={id}>
      <RadioGroup.Root className="segmented" aria-label={label} value={value}
        onValueChange={next => { const found = options.find(([key]) => key === next); if (found) onChange(found[0]); }} orientation="horizontal" loop>
        {options.map(([key, text, description]) => (
          <RadioGroup.Item className="segment" key={key} value={key} aria-label={description || text} title={description}>
            {value === key && <motion.span className="segment-highlight" layoutId="selected"
              transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
            <span className="segment-label">{text}</span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </LayoutGroup>
  );
}
