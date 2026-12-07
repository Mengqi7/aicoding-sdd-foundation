# 本轮设计增量与模块合同

权威产品思想沿用v4.2。本轮仅本地导出任务包/手工实施/候选登记，不调用宿主SDK。run prepare记录本地任务；record只接受实际Git可取提交、完整增量和当前attempt，任务未结束或来源失配不放行。

核心Agent负责唯一合同、schema、纯转换、动作和覆盖；IO Agent负责路径/store/Git/runner/XML；主代理负责CLI、共享包配置、全链测试和阶段交付。共享core接口先锁定，两Agent不改同一文件。

文件分区：src产品，tests反例与真实入口，examples/consumer-project模拟接入，.sdd/changes/self-development真实交付，.sdd/local原始证据忽略Git。designs保留架构历史与自举经验，不复制业务规格成另一事实源。

本轮最小依赖锁：TypeScript 5.9.3、@types/node 22.19.1、zod 4.6.7、fast-xml-parser 5.12.1。安装只在本项目，不改变全局运行时。

限制：完整跨宿主/CI/外部环境仍未验证，不能为达到全链目标降级为静默pass。
