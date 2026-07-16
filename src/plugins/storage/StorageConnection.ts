import type { KeyValueStore } from "./KeyValueStore.js";

export interface StorageConnection {
  /** 同一个连接下开一张"表"/collection，多次调用相同 name 复用同一张表。 */
  namespace<T = unknown>(name: string): KeyValueStore<T>;
  close(): Promise<void>;
}

const NAMESPACE_PATTERN = /^[a-zA-Z0-9_]+$/;

/**
 * SQL 表名/Mongo collection 名没法用参数化查询绑定，只能拼字符串。
 * 这里的 namespace 目前都来自我们自己代码里的常量，风险很低，
 * 但既然接受任意字符串，仍需要白名单校验，防止误用时的注入面。
 */
export function assertValidNamespace(name: string): void {
  if (!NAMESPACE_PATTERN.test(name)) {
    throw new Error(
      `Invalid storage namespace "${name}": only letters, digits and underscores are allowed`,
    );
  }
}
