"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw, Server } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { fetchHealth } from "@/lib/api";

export function HealthStatusCard() {
  const { toast } = useToast();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["backend-health"],
    queryFn: fetchHealth,
    retry: false,
  });

  const handleRefresh = async () => {
    const result = await refetch();
    if (result.isSuccess) {
      toast({
        title: "Backend reachable",
        description: `Status: ${result.data.status.toUpperCase()} (${result.data.environment})`,
      });
    } else {
      toast({
        title: "Backend unreachable",
        description: "Start FastAPI on port 8000 to verify live API health.",
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="border-border/80 bg-card/80">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Server className="h-4 w-4 text-primary" />
            System Health Telemetry
          </CardTitle>
          <CardDescription className="mt-1 text-xs">
            Live probe to FastAPI <code className="font-mono">/health</code>
          </CardDescription>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleRefresh}
          disabled={isFetching}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
          />
          Probe
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <p className="font-mono text-xs text-muted-foreground">
            Connecting to backend API...
          </p>
        ) : isError ? (
          <div className="flex items-center justify-between rounded-md border border-border bg-background/60 px-3 py-2">
            <span className="font-mono text-xs text-muted-foreground">
              {error instanceof Error ? error.message : "API offline"}
            </span>
            <Badge variant="warning">Offline</Badge>
          </div>
        ) : data ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-md border border-border bg-background/60 px-3 py-2">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                <span className="font-mono text-xs">{data.app}</span>
              </div>
              <Badge variant={data.status === "ok" ? "success" : "warning"}>
                {data.status}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(data.services).map(([name, service]) => (
                <div
                  key={name}
                  className="flex items-center justify-between rounded-md border border-border bg-background/40 px-3 py-2"
                >
                  <span className="font-mono text-xs capitalize text-muted-foreground">
                    {name}
                  </span>
                  <Badge
                    variant={service.status === "up" ? "success" : "destructive"}
                  >
                    {service.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
