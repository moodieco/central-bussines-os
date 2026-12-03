import * as React from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  change,
  invert = false,
  icon,
  children,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  change?: string | null;
  invert?: boolean;
  icon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const isNegative = typeof change === "string" && change.trim().startsWith("-");
  const isGood = invert ? isNegative : !isNegative;

  return (
    <Card className={cn("overflow-hidden", className)}>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardDescription className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {label}
          </CardDescription>
          {icon && (
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              {icon}
            </div>
          )}
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <CardTitle className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
            {value}
          </CardTitle>
          {change && (
            <Badge
              variant={isGood ? "success" : "destructive"}
              className="tabular-nums"
            >
              {isNegative ? (
                <TrendingDown className="h-3 w-3" />
              ) : (
                <TrendingUp className="h-3 w-3" />
              )}
              {change}
            </Badge>
          )}
        </div>
      </CardHeader>
      {(hint || children) && (
        <CardFooter className="flex-col items-start gap-1.5 py-2.5 text-xs">
          {children}
          {hint && <span className="text-muted-foreground">{hint}</span>}
        </CardFooter>
      )}
    </Card>
  );
}
