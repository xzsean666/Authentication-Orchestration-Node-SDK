export interface KeyValueStore<T = unknown> {
  get(key: string): Promise<T | null>;
  set(key: string, value: T): Promise<void>;
  /** 仅当 key 不存在时写入；返回是否写入成功（false = key 已存在，未覆盖）。 */
  setIfNotExists(key: string, value: T): Promise<boolean>;
}
