type BrandLogoProps = {
  compact?: boolean;
};

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className={compact ? "brand brand--compact" : "brand"}>
      <img src="/logo-display.png" alt="Barry Coder" />
    </div>
  );
}
