"use client";
import { useMemo, useState } from "react";
import { useAgentSelection } from "@/hooks/useAgentSelection";
import { useViewMode } from "@/hooks/useViewMode";
import { isRunningAgent } from "@/lib/liveState";
import { AgentActivityPanel } from "../formation/AgentActivityPanel";
import { RunStrip } from "../formation/RunStrip";
import { StoryPanel } from "../formation/StoryPanel";
import { TokenStrip } from "../formation/TokenStrip";
import { useFormation } from "../formation/useFormation";
import { AgentInspector } from "../inspector/AgentInspector";
import { AgentNetworkPanel } from "../network/AgentNetworkPanel";
import { PlanReview } from "../report/PlanReview";
import { ReportPanel } from "../report/ReportPanel";
import { TasksPanel } from "../tasks/TasksPanel";
import { TimelinePanel } from "../timeline/TimelinePanel";
import { DashboardHeader, type HeaderStats } from "./DashboardHeader";
import { RunScope, type RunScopeContext } from "./RunScope";

type MobileView = "network" | "timeline" | "tasks" | "report";
const MOBILE_VIEWS: { id: MobileView; label: string }[] = [
  { id: "network", label: "Agents" },
  { id: "timeline", label: "Timeline" },
  { id: "tasks", label: "Tasks" },
  { id: "report", label: "Answer" },
];

/**
 * Simple view: the agents at work as a calm graph, the story in plain sentences, and the answer.
 * For people who do not need the technical details.
 */
function SimpleBody({ ctx, onShowDetails }: { ctx: RunScopeContext; onShowDetails: () => void }) {
  const { live, events, stream } = ctx;
  const formation = useFormation(live.run, live.agents, events);
  // A plan that waits for the user comes first. Later the answer stands below the graph.
  const planWaits = live.run.phase === "plan_review" && live.run.status === "awaiting_approval";
  const report = <ReportPanel run={live.run} tasks={live.tasks} agents={live.agents} runEnded={live.ended} className={planWaits ? "" : "min-h-[40vh]"} />;
  return (
    <div className="flex flex-1 flex-col gap-3 p-3">
      <RunStrip run={live.run} agents={live.agents} waitingCount={formation.waiting.size} />
      {planWaits ? report : null}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
        <AgentNetworkPanel
          title="Agents at work"
          simple
          agents={live.agents}
          tasks={live.tasks}
          events={events}
          runEnded={live.ended}
          live={stream.status === "open"}
          selectedAgentId={null}
          onSelectAgent={() => undefined}
          waiting={formation.waiting}
          planned={formation.planned}
          final={formation.final}
          className="h-[420px] lg:h-[520px]"
        />
        <StoryPanel run={live.run} agents={live.agents} events={events} waitingCount={formation.waiting.size} />
      </div>
      {planWaits ? null : report}
      <p className="text-center text-[13px] text-fg-3">
        <button type="button" className="text-fg-2 underline underline-offset-2 hover:text-fg" onClick={onShowDetails}>
          Show the agents, timeline and tasks
        </button>
      </p>
    </div>
  );
}

function DashboardBody({ ctx }: { ctx: RunScopeContext }) {
  const { live, events, runId, stream } = ctx;
  const { selectedAgentId, inspectorAgentId, selectAgent, closeInspector } = useAgentSelection();
  const [mobileView, setMobileView] = useState<MobileView>("network");
  const formation = useFormation(live.run, live.agents, events);
  const agentById = useMemo(() => new Map(live.agents.map((a) => [a.id, a])), [live.agents]);
  // Ignore a selection that does not belong to this run. Without a selection the panel follows the work.
  const selected = selectedAgentId && agentById.has(selectedAgentId) ? selectedAgentId : null;
  const shownId = selected ?? formation.followId;
  const shown = shownId ? (agentById.get(shownId) ?? null) : null;
  const reviewingPlan = live.run.coding_mode && live.run.phase === "plan_review" && live.run.status === "awaiting_approval";

  const show = (view: MobileView) => (mobileView === view ? "flex" : "hidden lg:flex");

  return (
    <div className="flex flex-1 flex-col gap-3 p-3">
      <RunStrip run={live.run} agents={live.agents} waitingCount={formation.waiting.size} />
      <div role="tablist" aria-label="Dashboard panels" className="flex gap-1 lg:hidden">
        {MOBILE_VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={mobileView === v.id}
            className="af-chip flex-1 justify-center py-1"
            onClick={() => setMobileView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </div>
      <div
        className={`${mobileView === "network" ? "grid" : "hidden lg:grid"} shrink-0 grid-cols-1 gap-3 lg:h-[max(620px,calc(100vh-15rem))] lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]`}
      >
        <AgentNetworkPanel
          agents={live.agents}
          tasks={live.tasks}
          events={events}
          runEnded={live.ended}
          live={stream.status === "open"}
          selectedAgentId={selected}
          onSelectAgent={selectAgent}
          waiting={formation.waiting}
          planned={formation.planned}
          final={formation.final}
          className="min-h-[480px]"
        />
        {reviewingPlan ? (
          <aside aria-label="Plan review" className="af-panel min-h-[320px] overflow-y-auto p-4">
            <PlanReview run={live.run} />
          </aside>
        ) : (
          <AgentActivityPanel
            agent={shown}
            agents={live.agents}
            tasks={live.tasks}
            events={events}
            runStartedAt={live.run.started_at}
            working={!!shown && !live.ended && (shown.status === "running" || shown.status === "reviewing")}
            onOpenDetails={(id) => selectAgent(id, true)}
            className="min-h-[320px]"
          />
        )}
      </div>
      <TokenStrip runId={runId} agents={live.agents} live={!live.ended} />
      <div className={`${mobileView === "timeline" || mobileView === "tasks" ? "grid" : "hidden lg:grid"} grid-cols-1 gap-3 lg:h-[440px] lg:grid-cols-2`}>
        <TimelinePanel
          agents={live.agents}
          events={events}
          tasks={live.tasks}
          selectedAgentId={selected}
          onSelectAgent={selectAgent}
          className={`${show("timeline")} min-h-[320px]`}
        />
        <TasksPanel
          runId={runId}
          tasks={live.tasks}
          agents={live.agents}
          events={events}
          runEnded={live.ended}
          runSource={live.run.source}
          className={`${show("tasks")} min-h-[320px]`}
        />
      </div>
      <ReportPanel
        run={live.run}
        tasks={live.tasks}
        agents={live.agents}
        runEnded={live.ended}
        planElsewhere={reviewingPlan}
        className={`${show("report")} min-h-[320px] shrink-0 lg:max-h-[85vh]`}
      />
      <AgentInspector
        agentId={inspectorAgentId}
        fallback={inspectorAgentId ? agentById.get(inspectorAgentId) : undefined}
        agents={agentById}
        runEnded={live.ended}
        onClose={closeInspector}
      />
    </div>
  );
}

/** Home page: the Multi-Agent Fleet dashboard. */
export function FleetDashboard() {
  const [view, setView] = useViewMode();
  return (
    <RunScope
      header={({ openNewRun, runControls, connection, live }) => {
        const stats: HeaderStats | null = live
          ? {
              totalAgents: live.agents.length,
              runningAgents: live.agents.filter(isRunningAgent).length,
              totalTasks: live.tasks.length,
              totalMessages: live.messageCount,
            }
          : null;
        return (
          <DashboardHeader
            stats={stats}
            run={live?.run ?? null}
            runSelector={runControls}
            connection={connection}
            onNewRun={openNewRun}
            view={view}
            onViewChange={setView}
          />
        );
      }}
    >
      {(ctx) => (view === "simple" ? <SimpleBody ctx={ctx} onShowDetails={() => setView("detailed")} /> : <DashboardBody ctx={ctx} />)}
    </RunScope>
  );
}
