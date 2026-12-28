import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide tabular-nums",
  {
    variants: {
      variant: {
        neutral: "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]",
        accent: "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]",
        pass: "border-[#6EE7B7] bg-[#ECFDF5] text-[#065F46]",
        warn: "border-[#FCD34D] bg-[#FFFBEB] text-[#92400E]",
        fail: "border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]",
        artifact: "border-[#CBD5E1] bg-[#F1F5F9] text-[#64748B]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
