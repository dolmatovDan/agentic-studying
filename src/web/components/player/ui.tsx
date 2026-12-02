import type { ComponentProps } from "react";
import { cn } from "@/lib/utils.ts";

/** Маленькая кнопка с рамкой (☰, скорость озвучки) — `.icon-btn` из прототипа. */
export function IconButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm leading-normal text-muted hover:text-text",
        className,
      )}
      {...props}
    />
  );
}

/** Кнопка навигации — `.btn` / `.btn.primary` из прототипа. */
export function NavButton({ primary, className, ...props }: ComponentProps<"button"> & { primary?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "cursor-pointer rounded-lg border border-line bg-surface px-4 py-2 text-[15px] leading-normal font-medium",
        "disabled:cursor-default disabled:opacity-40",
        primary && "border-accent bg-accent text-white",
        className,
      )}
      {...props}
    />
  );
}
