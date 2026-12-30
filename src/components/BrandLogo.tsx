import type { FC } from 'react';

interface BrandLogoProps {
  variant?: 'on-dark' | 'on-light';
  size?: 'header' | 'mobile' | 'footer' | 'sidebar' | 'auth';
}

/**
 * Shared BrandLogo component using official vector wordmarks extracted from
 * Swimora Logo Dark.pdf (`#040D23` dark / `#FFFFFF` reversed + `#2DE2E2` aqua wave).
 */
export const BrandLogo: FC<BrandLogoProps> = ({
  variant = 'on-dark',
  size = 'header',
}) => {
  const sizeClass = `brand-logo-img-${size}`;
  const src =
    variant === 'on-dark'
      ? '/images/swimora-wordmark-reversed.svg'
      : '/images/swimora-wordmark-dark.svg';

  return (
    <img
      src={src}
      alt="Swimora"
      width={1951}
      height={403}
      className={`brand-logo-img ${sizeClass}`}
    />
  );
};
