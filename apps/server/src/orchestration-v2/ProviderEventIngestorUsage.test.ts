// Fork: the fork's token-speed and subagent usage tests. Upstream moved ingestor coverage to
// story specs (story/specs/provider-event-ingestor.story.ts), whose harness cannot swap in a
// usage calibration, so these keep a minimal real-layer harness of their own.
import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { MessageId, NodeId, type ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
  OrchestrationV2Subagent,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerConfig from "../config.ts";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import { UsageCalibration } from "../usage/UsageCalibration.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as EventSink from "./EventSink.ts";
import * as EventStore from "./EventStore.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProviderEventIngestor from "./ProviderEventIngestor.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";

const layerTestDatabase = SqlitePersistence.layerMemory;
const layerTestStores = Layer.merge(
  EventStore.layer,
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layer)),
).pipe(Layer.provide(layerTestDatabase));
const layerTestEventSink = EventSink.layer.pipe(
  Layer.provide(Layer.mergeAll(layerTestStores, layerTestDatabase)),
);
const layerGit = GitVcsDriver.layer.pipe(
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "ingestor-usage-git-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);
const layerBase = Layer.mergeAll(
  ProviderInstanceRegistry.layerEmpty,
  layerTestStores,
  layerTestEventSink,
  IdAllocator.layer,
  ThreadCommandExecutor.layer,
).pipe(Layer.provideMerge(layerGit));
const layerTest = ProviderEventIngestor.layer.pipe(
  Layer.provideMerge(layerBase),
  Layer.provideMerge(layerTestDatabase),
);

const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.4",
} satisfies ModelSelection;
const CODEX_DRIVER = ProviderDriverKind.make("codex");

function threadCreatedEvent(
  now: DateTime.Utc,
): Effect.Effect<
  OrchestrationV2DomainEvent,
  IdAllocator.IdAllocatorV2Error,
  IdAllocator.IdAllocatorV2
> {
  return Effect.gen(function* () {
    const idAllocator = yield* IdAllocator.IdAllocatorV2;
    const projectId = yield* idAllocator.allocate.project({
      fixtureName: "provider-event-ingestor",
    });
    const threadId = yield* idAllocator.allocate.thread({
      fixtureName: "provider-event-ingestor",
      projectId,
    });
    const providerThreadId = idAllocator.derive.providerThread({
      driver: CODEX_DRIVER,
      nativeThreadId: "native-thread",
    });
    const thread: OrchestrationV2AppThread = {
      createdBy: "user",
      creationSource: "web",
      id: threadId,
      projectId,
      title: "Provider event ingestor",
      providerInstanceId: modelSelection.instanceId,
      modelSelection: modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      branchPullRequest: null,
      activeOrderKey: null,
      activeProviderThreadId: providerThreadId,
      lineage: {
        parentThreadId: null,
        relationshipToParent: null,
        rootThreadId: threadId,
      },
      forkedFrom: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      lastVisitedAt: null,
      deletedAt: null,
    };

    return {
      id: yield* idAllocator.allocate.event({ threadId }),
      type: "thread.created",
      threadId,
      occurredAt: now,
      payload: thread,
    };
  });
}

it.effect("times a finished turn's output without the time its tools ran", () =>
  Effect.gen(function* () {
    const now = yield* DateTime.now;
    const at = (ms: number) => DateTime.makeUnsafe(DateTime.toEpochMillis(now) + ms);
    const eventSink = yield* EventSink.EventSinkV2;
    const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
    const ingestor = yield* ProviderEventIngestor.ProviderEventIngestorV2;
    const idAllocator = yield* IdAllocator.IdAllocatorV2;
    const threadEvent = yield* threadCreatedEvent(now);
    const threadId = threadEvent.threadId;
    yield* eventSink.write({ events: [threadEvent] });
    const providerSessionId = yield* idAllocator.allocate.providerSession({
      providerInstanceId: modelSelection.instanceId,
      threadId,
    });
    const providerThreadId = idAllocator.derive.providerThread({
      driver: CODEX_DRIVER,
      nativeThreadId: "speed-thread",
    });
    const providerTurnId = idAllocator.derive.providerTurn({
      driver: CODEX_DRIVER,
      nativeTurnId: "speed-turn",
    });
    const ingest = (event: ProviderEventIngestor.ProviderEventIngestInput["event"]) =>
      ingestor.ingestNormalized({
        providerSessionId,
        providerInstanceId: modelSelection.instanceId,
        threadId,
        event,
      });
    yield* ingest({
      type: "turn_item.updated",
      driver: CODEX_DRIVER,
      turnItem: {
        id: TurnItemId.make(`${threadId}:speed-command`),
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId,
        providerTurnId,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: "completed",
        title: null,
        startedAt: at(2_000),
        completedAt: at(8_000),
        updatedAt: at(8_000),
        type: "command_execution",
        input: "vp test run",
      },
    });
    const providerTurn = {
      id: providerTurnId,
      providerThreadId,
      nodeId: NodeId.make("node:speed-turn"),
      runAttemptId: null,
      nativeTurnRef: null,
      ordinal: 1,
      status: "completed" as const,
      startedAt: now,
      completedAt: at(10_000),
      turnTokenUsage: {
        usageStatus: "complete" as const,
        usageScope: "main_agent" as const,
        hasSubagents: false,
        inputTokens: 400,
        outputTokens: 200,
      },
    };
    yield* ingest({ type: "provider_turn.updated", driver: CODEX_DRIVER, providerTurn });
    const stored = (yield* projectionStore.getThreadProjection(threadId)).providerTurns;
    assert.equal(stored.find((turn) => turn.id === providerTurnId)?.outputGenerationMs, 4_000);

    // A provider's own timing wins.
    yield* ingest({
      type: "provider_turn.updated",
      driver: CODEX_DRIVER,
      providerTurn: { ...providerTurn, outputGenerationMs: 3_000 },
    });
    const timed = (yield* projectionStore.getThreadProjection(threadId)).providerTurns;
    assert.equal(timed.find((turn) => turn.id === providerTurnId)?.outputGenerationMs, 3_000);

    // A provider with no token counts (Kiro) gets its output estimated from what the model wrote.
    const uncountedTurnId = idAllocator.derive.providerTurn({
      driver: CODEX_DRIVER,
      nativeTurnId: "speed-turn-uncounted",
    });
    yield* ingest({
      type: "turn_item.updated",
      driver: CODEX_DRIVER,
      turnItem: {
        id: TurnItemId.make(`${threadId}:speed-reply`),
        threadId,
        runId: null,
        nodeId: null,
        providerThreadId,
        providerTurnId: uncountedTurnId,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 2,
        status: "completed",
        title: null,
        startedAt: at(11_000),
        completedAt: at(15_000),
        updatedAt: at(15_000),
        type: "assistant_message",
        messageId: MessageId.make(`${threadId}:speed-reply`),
        streaming: false,
        text: "x".repeat(400),
      },
    });
    yield* ingest({
      type: "provider_turn.updated",
      driver: CODEX_DRIVER,
      providerTurn: {
        ...providerTurn,
        id: uncountedTurnId,
        ordinal: 2,
        startedAt: at(10_000),
        completedAt: at(15_000),
        turnTokenUsage: {
          usageStatus: "unavailable",
          usageScope: "main_agent",
          hasSubagents: false,
        },
      },
    });
    const uncounted = (yield* projectionStore.getThreadProjection(threadId)).providerTurns.find(
      (turn) => turn.id === uncountedTurnId,
    );
    assert.equal(uncounted?.estimatedOutputTokens, 200);
    assert.equal(uncounted?.outputGenerationMs, 5_000);
    assert.equal(
      timed.find((turn) => turn.id === providerTurnId)?.estimatedOutputTokens,
      undefined,
    );
  }).pipe(Effect.provide(layerTest)),
);

it.effect.each(["app_owned", "provider_native"] as const)(
  "copies a %s subagent's token count from its thread to the parent",
  (origin) =>
    Effect.gen(function* () {
      const now = yield* DateTime.now;
      const eventSink = yield* EventSink.EventSinkV2;
      const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
      const idAllocator = yield* IdAllocator.IdAllocatorV2;
      const rootEvent = yield* threadCreatedEvent(now);
      if (rootEvent.type !== "thread.created") {
        throw new Error("Expected a thread.created fixture event");
      }
      // The copy runs on a detached fiber, so the test waits for the sink to commit it.
      const parentCountWritten = yield* Deferred.make<void>();
      const ingestor = yield* ProviderEventIngestor.ProviderEventIngestorV2.pipe(
        Effect.provide(Layer.fresh(ProviderEventIngestor.layer)),
        Effect.provideService(
          EventSink.EventSinkV2,
          EventSink.EventSinkV2.of({
            ...eventSink,
            write: (input) =>
              eventSink
                .write(input)
                .pipe(
                  Effect.tap(() =>
                    input.events.some(
                      (event) =>
                        event.type === "subagent.updated" &&
                        event.threadId === rootEvent.threadId &&
                        event.payload.usage?.totalTokens === 12_345,
                    )
                      ? Deferred.succeed(parentCountWritten, undefined)
                      : Effect.void,
                  ),
                ),
          }),
        ),
      );
      const childThreadId = idAllocator.derive.threadFromProviderThread({
        driver: CODEX_DRIVER,
        nativeThreadId: `native-${origin}-child`,
      });
      const providerSessionId = yield* idAllocator.allocate.providerSession({
        providerInstanceId: modelSelection.instanceId,
        threadId: rootEvent.threadId,
      });
      const ingest = (
        threadId: ThreadId,
        event: ProviderEventIngestor.ProviderEventIngestInput["event"],
      ) =>
        ingestor.ingestNormalized({
          providerSessionId,
          providerInstanceId: modelSelection.instanceId,
          threadId,
          event,
        });
      yield* eventSink.write({ events: [rootEvent] });
      yield* ingest(rootEvent.threadId, {
        type: "app_thread.created",
        driver: CODEX_DRIVER,
        appThread: {
          ...rootEvent.payload,
          id: childThreadId,
          title: "delegated review",
          activeProviderThreadId: null,
          lineage: {
            parentThreadId: rootEvent.threadId,
            relationshipToParent: "subagent",
            rootThreadId: rootEvent.threadId,
          },
        },
      });
      const task = {
        id: NodeId.make(`node:${origin}-task`),
        threadId: rootEvent.threadId,
        runId: null,
        parentNodeId: NodeId.make("node:root"),
        origin,
        createdBy: "agent",
        driver: CODEX_DRIVER,
        providerInstanceId: modelSelection.instanceId,
        providerThreadId: null,
        childThreadId,
        nativeTaskRef: null,
        prompt: "Review the design",
        title: "delegated review",
        model: modelSelection.model,
        status: "running",
        result: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
      } satisfies OrchestrationV2Subagent;
      yield* ingest(rootEvent.threadId, {
        type: "subagent.updated",
        driver: CODEX_DRIVER,
        subagent: task,
      });

      yield* ingest(childThreadId, {
        type: "provider_thread.updated",
        driver: CODEX_DRIVER,
        providerThread: {
          id: idAllocator.derive.providerThread({
            driver: CODEX_DRIVER,
            nativeThreadId: `native-${origin}-child`,
          }),
          driver: CODEX_DRIVER,
          providerInstanceId: modelSelection.instanceId,
          providerSessionId,
          appThreadId: childThreadId,
          ownerNodeId: null,
          nativeThreadRef: {
            driver: CODEX_DRIVER,
            nativeId: `native-${origin}-child`,
            strength: "strong",
          },
          nativeConversationHeadRef: null,
          status: "idle",
          firstRunOrdinal: null,
          lastRunOrdinal: null,
          handoffIds: [],
          forkedFrom: null,
          contextUsage: { usedTokens: 12_345 },
          createdAt: now,
          updatedAt: now,
        },
      });

      const parentTask = projectionStore
        .getThreadRecords(rootEvent.threadId, ["subagents"])
        .pipe(Effect.map(({ subagents }) => subagents.find((entry) => entry.id === task.id)));
      yield* Deferred.await(parentCountWritten);
      const copied = yield* parentTask;
      assert.deepEqual(copied?.usage, { totalTokens: 12_345 });
      assert.equal(copied?.status, "running");

      // A later status update that does not carry the count keeps it.
      yield* ingest(rootEvent.threadId, {
        type: "subagent.updated",
        driver: CODEX_DRIVER,
        subagent: { ...task, status: "completed", completedAt: now },
      });
      const completed = yield* parentTask;
      assert.equal(completed?.status, "completed");
      assert.deepEqual(completed?.usage, { totalTokens: 12_345 });
      const projected = yield* projectionStore.getThreadProjection(rootEvent.threadId);
      assert.deepEqual(projected.subagents.find((entry) => entry.id === task.id)?.usage, {
        totalTokens: 12_345,
      });
    }).pipe(Effect.provide(layerTest)),
);

it.effect("adds a delegated subagent's finished turn to its account and its parent's row", () => {
  const recorded: Array<{ readonly instanceId: string; readonly model?: string; cost: number }> =
    [];
  const layerCalibration = Layer.succeed(UsageCalibration, {
    recordCost: ({ instanceId, model, cost }) => {
      recorded.push({ instanceId, ...(model === undefined ? {} : { model }), cost });
    },
    limitShares: ({ cost }) => [{ id: "primary", label: "Session", percent: cost * 100 }],
    costPerToken: () => 1e-6,
  });
  return Effect.gen(function* () {
    const now = yield* DateTime.now;
    const eventSink = yield* EventSink.EventSinkV2;
    const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
    const idAllocator = yield* IdAllocator.IdAllocatorV2;
    const rootEvent = yield* threadCreatedEvent(now);
    if (rootEvent.type !== "thread.created") {
      throw new Error("Expected a thread.created fixture event");
    }
    const cost = 0.2 * 1.25 + 0.8 * 0.125 + 0.01 * 10;
    const settled = (entry: OrchestrationV2Subagent | undefined) =>
      Math.abs((entry?.usage?.limits?.[0]?.cost ?? 0) - 2 * cost) < 1e-6;
    // Each turn's cost lands on a detached fiber, so the test waits for the sink to commit both.
    const parentCostWritten = yield* Deferred.make<void>();
    const parentEstimateWritten = yield* Deferred.make<void>();
    const estimated = (entry: OrchestrationV2Subagent | undefined) =>
      Math.abs((entry?.usage?.limits?.[0]?.cost ?? 0) - 0.05) < 1e-6;
    const ingestor = yield* ProviderEventIngestor.ProviderEventIngestorV2.pipe(
      Effect.provide(
        Layer.fresh(ProviderEventIngestor.layer).pipe(Layer.provide(layerCalibration)),
      ),
      Effect.provideService(
        EventSink.EventSinkV2,
        EventSink.EventSinkV2.of({
          ...eventSink,
          write: (input) =>
            eventSink
              .write(input)
              .pipe(
                Effect.tap(() =>
                  input.events.some(
                    (event) =>
                      event.type === "subagent.updated" &&
                      event.threadId === rootEvent.threadId &&
                      settled(event.payload),
                  )
                    ? Deferred.succeed(parentCostWritten, undefined)
                    : input.events.some(
                          (event) =>
                            event.type === "subagent.updated" &&
                            event.threadId === rootEvent.threadId &&
                            estimated(event.payload),
                        )
                      ? Deferred.succeed(parentEstimateWritten, undefined)
                      : Effect.void,
                ),
              ),
        }),
      ),
    );
    const childThreadId = idAllocator.derive.threadFromProviderThread({
      driver: CODEX_DRIVER,
      nativeThreadId: "native-costed-child",
    });
    const providerSessionId = yield* idAllocator.allocate.providerSession({
      providerInstanceId: modelSelection.instanceId,
      threadId: rootEvent.threadId,
    });
    const ingest = (
      threadId: ThreadId,
      event: ProviderEventIngestor.ProviderEventIngestInput["event"],
    ) =>
      ingestor.ingestNormalized({
        providerSessionId,
        providerInstanceId: modelSelection.instanceId,
        threadId,
        analyticsContext: { modelSelection },
        event,
      });
    yield* eventSink.write({ events: [rootEvent] });
    yield* ingest(rootEvent.threadId, {
      type: "app_thread.created",
      driver: CODEX_DRIVER,
      appThread: {
        ...rootEvent.payload,
        id: childThreadId,
        title: "costed review",
        activeProviderThreadId: null,
        lineage: {
          parentThreadId: rootEvent.threadId,
          relationshipToParent: "subagent",
          rootThreadId: rootEvent.threadId,
        },
      },
    });
    const task = {
      id: NodeId.make("node:costed-task"),
      threadId: rootEvent.threadId,
      runId: null,
      parentNodeId: NodeId.make("node:root"),
      origin: "app_owned",
      createdBy: "agent",
      driver: CODEX_DRIVER,
      providerInstanceId: modelSelection.instanceId,
      providerThreadId: null,
      childThreadId,
      nativeTaskRef: null,
      prompt: "Review the design",
      title: "costed review",
      model: modelSelection.model,
      status: "running",
      result: null,
      startedAt: now,
      completedAt: null,
      updatedAt: now,
    } satisfies OrchestrationV2Subagent;
    yield* ingest(rootEvent.threadId, {
      type: "subagent.updated",
      driver: CODEX_DRIVER,
      subagent: task,
    });

    const providerThreadId = idAllocator.derive.providerThread({
      driver: CODEX_DRIVER,
      nativeThreadId: "native-costed-child",
    });
    const finishedTurn = (nativeTurnId: string, ordinal: number) => ({
      type: "provider_turn.updated" as const,
      driver: CODEX_DRIVER,
      threadId: childThreadId,
      providerTurn: {
        id: idAllocator.derive.providerTurn({ driver: CODEX_DRIVER, nativeTurnId }),
        providerThreadId,
        nodeId: NodeId.make(`node:${nativeTurnId}`),
        runAttemptId: null,
        nativeTurnRef: null,
        ordinal,
        status: "completed" as const,
        startedAt: now,
        completedAt: now,
        // GPT: $1.25 input, $0.125 cached input, $10 output per million tokens.
        turnTokenUsage: {
          usageStatus: "complete" as const,
          usageScope: "main_agent" as const,
          hasSubagents: false,
          inputTokens: 1_000_000,
          cachedInputTokens: 800_000,
          outputTokens: 10_000,
        },
      },
    });
    // While the first turn runs, the row shows 50k live tokens at 1e-6 per token.
    yield* ingest(childThreadId, {
      type: "provider_thread.updated",
      driver: CODEX_DRIVER,
      providerThread: {
        id: providerThreadId,
        driver: CODEX_DRIVER,
        providerInstanceId: modelSelection.instanceId,
        providerSessionId,
        appThreadId: childThreadId,
        ownerNodeId: null,
        nativeThreadRef: {
          driver: CODEX_DRIVER,
          nativeId: "native-costed-child",
          strength: "strong",
        },
        nativeConversationHeadRef: null,
        status: "idle",
        firstRunOrdinal: null,
        lastRunOrdinal: null,
        handoffIds: [],
        forkedFrom: null,
        contextUsage: { usedTokens: 50_000 },
        createdAt: now,
        updatedAt: now,
      },
    });
    yield* Deferred.await(parentEstimateWritten);

    // The finished turns' real cost replaces the estimate.
    yield* ingest(childThreadId, finishedTurn("costed-turn-1", 1));
    yield* ingest(childThreadId, finishedTurn("costed-turn-1", 1));
    yield* ingest(childThreadId, finishedTurn("costed-turn-2", 2));

    assert.lengthOf(recorded, 2);
    assert.equal(recorded[0]?.instanceId, modelSelection.instanceId);
    assert.equal(recorded[0]?.model, modelSelection.model);
    assert.closeTo(recorded[0]!.cost, cost, 1e-9);

    const parentTask = projectionStore
      .getThreadRecords(rootEvent.threadId, ["subagents"])
      .pipe(Effect.map(({ subagents }) => subagents.find((entry) => entry.id === task.id)));
    yield* Deferred.await(parentCostWritten);
    const copied = yield* parentTask;
    const share = copied?.usage?.limits?.[0];
    assert.equal(share?.providerInstanceId, modelSelection.instanceId);
    assert.closeTo(share!.cost, 2 * cost, 1e-6);
    assert.deepEqual(
      share?.windows.map((window) => window.label),
      ["Session"],
    );
    assert.closeTo(share!.windows[0]!.percent, 2 * cost * 100, 1e-3);
  }).pipe(Effect.provide(layerTest.pipe(Layer.provide(layerCalibration))));
});
