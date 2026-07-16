/**
 * 可插拔的登录频率限制钩子。SDK 不内置任何具体实现（内存/Redis/数据库），
 * 由业务层实现并通过 AuthClientConfig.rateLimiter 注入——与 UserStore 是同一个模式。
 */
export interface RateLimiter {
  /**
   * 返回 false 表示这次调用应被拒绝（超出频率限制）。
   * key 由实现自行从 providerName/input 中提取（例如按 identifier、IP 限流）。
   *
   * ⚠️ `input` 是调用方传给 `AuthClient.login` 的原始凭证，对 PasswordProvider
   * 来说包含明文密码。实现里不要把 `input` 原样打日志/上报。
   *
   * 这个方法抛出的异常会被 `AuthClient` 当作"限流失败，fail-closed"处理
   * （转换成 `AuthError("RATE_LIMITED")`，而不是放行）——限流器本身故障
   * 往往正是最需要被拦截的时候，实现里不需要自己再吞掉异常来"保证可用性"。
   */
  consume(providerName: string, input: unknown): Promise<boolean>;
}
