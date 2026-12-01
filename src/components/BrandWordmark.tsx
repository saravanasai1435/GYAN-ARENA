import React from 'react';

interface BrandWordmarkProps {
  className?: string;
  inverted?: boolean;
}

/**
 * Renders "KVSR HAPpy LEARN" with the two letters "py" styled distinctively
 * so readers immediately see both "KVSR HAP LEARN" and "KVSR HAPpy LEARN".
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  className = '',
  inverted = false,
}) => {
  return (
    <span className={`inline-flex items-baseline font-display font-bold tracking-tight ${className}`}>
      <span>KVSR&nbsp;HAP</span>
      <span
        className={`italic font-semibold text-[0.82em] px-[0.04em] tracking-normal ${
          inverted
            ? 'text-[#6bd8cb]'
            : 'text-[#006a61] dark:text-[#6bd8cb] underline decoration-[#6bd8cb]/70 decoration-2 underline-offset-2'
        }`}
      >
        py
      </span>
      <span>&nbsp;LEARN</span>
    </span>
  );
};
