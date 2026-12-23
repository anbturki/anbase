import {
  type AfterHook,
  type BeforeHook,
  defineExtensionPoints,
  type ErrorHook,
  type ExtensionPlugin,
  type Extensions,
  type HooksOf,
  hookPoints,
  type Override,
  type OverridesOf,
  overridePoints,
} from "@anbase/extend";
import { RESOURCE_OPERATIONS, type ResourceOperation } from "./constants";
import type {
  ResourceListQuery,
  ResourcePage,
  ResourceScope,
} from "./repository-port";

export interface ResourceListInput {
  readonly scope: ResourceScope;
  readonly query: ResourceListQuery;
}

export interface ResourceIdInput<Id> {
  readonly scope: ResourceScope;
  readonly id: Id;
}

export interface ResourceCreateInput<Create> {
  readonly scope: ResourceScope;
  readonly input: Create;
}

export interface ResourceUpdateInput<Update, Id> {
  readonly scope: ResourceScope;
  readonly id: Id;
  readonly input: Update;
}

/** Hooks see which resource the call is for; the scope travels in the input. */
export interface ResourceHookContext {
  readonly resource: string;
}

export interface ResourceHookSignatures<Row, Create, Update, Id> {
  beforeList: BeforeHook<ResourceListInput, ResourceHookContext>;
  afterList: AfterHook<
    ResourceListInput,
    ResourcePage<Row>,
    ResourceHookContext
  >;
  beforeGet: BeforeHook<ResourceIdInput<Id>, ResourceHookContext>;
  afterGet: AfterHook<ResourceIdInput<Id>, Row, ResourceHookContext>;
  beforeCreate: BeforeHook<ResourceCreateInput<Create>, ResourceHookContext>;
  afterCreate: AfterHook<ResourceCreateInput<Create>, Row, ResourceHookContext>;
  beforeUpdate: BeforeHook<
    ResourceUpdateInput<Update, Id>,
    ResourceHookContext
  >;
  afterUpdate: AfterHook<
    ResourceUpdateInput<Update, Id>,
    Row,
    ResourceHookContext
  >;
  beforeDelete: BeforeHook<ResourceIdInput<Id>, ResourceHookContext>;
  afterDelete: AfterHook<ResourceIdInput<Id>, void, ResourceHookContext>;
  onError: ErrorHook<ResourceOperation, ResourceHookContext>;
}

export interface ResourceOverrideSignatures<Row, Create, Update, Id> {
  list: Override<ResourceListInput, ResourcePage<Row>>;
  get: Override<ResourceIdInput<Id>, Row>;
  create: Override<ResourceCreateInput<Create>, Row>;
  update: Override<ResourceUpdateInput<Update, Id>, Row>;
  delete: Override<ResourceIdInput<Id>, void>;
}

type AnyHookSignatures = ResourceHookSignatures<
  unknown,
  unknown,
  unknown,
  unknown
>;
type AnyOverrideSignatures = ResourceOverrideSignatures<
  unknown,
  unknown,
  unknown,
  unknown
>;

export const RESOURCE_HOOK_POINTS = hookPoints<AnyHookSignatures>()([
  "beforeList",
  "afterList",
  "beforeGet",
  "afterGet",
  "beforeCreate",
  "afterCreate",
  "beforeUpdate",
  "afterUpdate",
  "beforeDelete",
  "afterDelete",
  "onError",
]);
export type ResourceHookPoint = (typeof RESOURCE_HOOK_POINTS)[number];

export const RESOURCE_OVERRIDE_POINTS = overridePoints<AnyOverrideSignatures>()(
  ["list", "get", "create", "update", "delete"],
);
export type ResourceOverridePoint = (typeof RESOURCE_OVERRIDE_POINTS)[number];

export type ResourceHooks<Row, Create, Update, Id = string> = HooksOf<
  ResourceHookSignatures<Row, Create, Update, Id>
>;
export type ResourceOverrides<Row, Create, Update, Id = string> = OverridesOf<
  ResourceOverrideSignatures<Row, Create, Update, Id>
>;
export type ResourcePlugin<Row, Create, Update, Id = string> = ExtensionPlugin<
  ResourceHooks<Row, Create, Update, Id>,
  ResourceOverrides<Row, Create, Update, Id>
>;
export type ResourceExtensions<Row, Create, Update, Id = string> = Extensions<
  ResourceHooks<Row, Create, Update, Id>,
  ResourceOverrides<Row, Create, Update, Id>
>;

export const RESOURCE_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/resource",
  options: {
    defaults: [
      "RESOURCE_PAGE_SIZE",
      "RESOURCE_REPOSITORY_DEFAULTS",
      "RESOURCE_HTTP_DEFAULTS",
    ],
  },
  adapters: {
    ports: [
      { port: "ResourceRepository" },
      { port: "ResourceErrorPort" },
      { port: "StandardSchemaV1" },
      { port: "KeysetCursorCodec" },
    ],
  },
  hooks: {
    operations: RESOURCE_OPERATIONS,
    points: RESOURCE_HOOK_POINTS,
    entry: "createResourceService",
  },
  overrides: {
    points: RESOURCE_OVERRIDE_POINTS,
    entry: "createResourceService",
  },
  plugins: { entry: "createResourceService" },
});
