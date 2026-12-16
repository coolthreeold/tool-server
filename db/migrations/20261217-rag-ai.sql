-- ============================================================================
-- tool-server：RAG / AI 模块数据库迁移
-- 适用：MySQL 8.0+（本机验证于 8.4）
-- 特性：幂等。整套脚本可以重复执行，已存在的表 / 列 / 权限 / 菜单一律跳过。
--
-- 执行方式（二选一）：
--   1) 命令行： mysql -u root -p tool-manage < 20261217-rag-ai.sql
--   2) 图形客户端（Navicat / DBeaver / Workbench）：整段执行
--      注意 DELIMITER 是客户端指令，不是 SQL 语句，只能用支持它的客户端执行；
--      如果你的客户端不支持 DELIMITER，把下面带 DELIMITER 的段落拆成单条语句逐条跑。
--
-- 为什么要有这份脚本：
--   代码里 synchronize: true 会在启动时自动建表 / 加列，但生产环境不该依赖它
--   （它也可能顺便改掉你不想动的东西，而且无法审计）。这份脚本是可控的等价物。
-- ============================================================================

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------------
-- 一、建表（表已存在则整段跳过）
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `rag_document` (
  `id` int unsigned NOT NULL AUTO_INCREMENT COMMENT '主键ID',
  `title` varchar(255) NOT NULL COMMENT '文档标题',
  `sourceType` enum('md','pdf','docx','image','url','txt') NOT NULL COMMENT '来源类型',
  `sourcePath` varchar(512) DEFAULT NULL COMMENT '源文件路径，用于追溯和重导',
  `fileHash` char(32) NOT NULL COMMENT '文件 md5，未变更则跳过重算',
  `status` enum('pending','chunking','embedding','ready','failed') NOT NULL DEFAULT 'pending' COMMENT '处理状态',
  `chunkCount` int unsigned NOT NULL DEFAULT '0' COMMENT '分块数量',
  `createTime` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
  `updateTime` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
  PRIMARY KEY (`id`),
  KEY `idx_doc_hash` (`fileHash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COMMENT='RAG 文档表';

CREATE TABLE IF NOT EXISTS `rag_chunk` (
  `id` int unsigned NOT NULL AUTO_INCREMENT COMMENT '主键ID',
  `documentId` int unsigned NOT NULL COMMENT '文档ID',
  `chunkIndex` int unsigned NOT NULL COMMENT '文档内分块序号',
  `content` text NOT NULL COMMENT '分块内容',
  `embedding` mediumblob COMMENT '向量(Float32Array buffer)',
  `embeddingModel` varchar(64) NOT NULL DEFAULT '' COMMENT '生成该向量的模型名，换模型时靠它筛出待重算的',
  `embeddingDim` smallint unsigned NOT NULL DEFAULT '0' COMMENT '向量维度，防止新旧维度混算',
  `tokenCount` int unsigned NOT NULL DEFAULT '0' COMMENT '内容 token 数',
  `headingPath` varchar(512) NOT NULL DEFAULT '' COMMENT '标题路径，用于标注引用位置',
  `createTime` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_chunk_doc_seq` (`documentId`,`chunkIndex`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COMMENT='RAG 分块表';

CREATE TABLE IF NOT EXISTS `rag_document_role` (
  `documentId` int unsigned NOT NULL COMMENT '文档ID',
  `roleId` int unsigned NOT NULL COMMENT '角色ID',
  PRIMARY KEY (`documentId`,`roleId`),
  KEY `idx_doc_role_role` (`roleId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COMMENT='文档-角色授权表';

CREATE TABLE IF NOT EXISTS `conversation` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `userId` bigint NOT NULL COMMENT '用户 id',
  `title` varchar(255) NOT NULL DEFAULT '新对话' COMMENT '会话标题',
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updatedAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3;

CREATE TABLE IF NOT EXISTS `message` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `conversationId` bigint NOT NULL COMMENT '会话 id',
  `role` enum('user','assistant','system') NOT NULL COMMENT '角色',
  `content` text NOT NULL COMMENT '消息内容',
  `promptTokens` bigint NOT NULL DEFAULT '0' COMMENT '提问消耗 token 数',
  `completionTokens` bigint NOT NULL DEFAULT '0' COMMENT '回答消耗 token 数',
  `totalTokens` bigint NOT NULL DEFAULT '0' COMMENT '总消耗 token 数',
  `status` enum('aborted','completed','failed') NOT NULL DEFAULT 'completed' COMMENT '状态',
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3;

-- ---------------------------------------------------------------------------
-- 二、补列（表已存在但结构是旧版时用）
--     MySQL 不支持 ADD COLUMN IF NOT EXISTS（那是 MariaDB 的语法），
--     所以用一个小存储过程查 information_schema 再决定要不要 ALTER。
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS `add_column_if_missing`;

DELIMITER $$
CREATE PROCEDURE `add_column_if_missing`(IN tbl VARCHAR(64), IN col VARCHAR(64), IN ddl TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = tbl AND COLUMN_NAME = col
  ) THEN
    SET @stmt = CONCAT('ALTER TABLE `', tbl, '` ADD COLUMN ', ddl);
    PREPARE run FROM @stmt;
    EXECUTE run;
    DEALLOCATE PREPARE run;
    SELECT CONCAT('已新增列：', tbl, '.', col) AS result;
  ELSE
    SELECT CONCAT('已存在，跳过：', tbl, '.', col) AS result;
  END IF;
END$$
DELIMITER ;

CALL `add_column_if_missing`('rag_chunk', 'headingPath',
  "`headingPath` varchar(512) NOT NULL DEFAULT '' COMMENT '标题路径，用于标注引用位置'");
CALL `add_column_if_missing`('rag_chunk', 'embeddingModel',
  "`embeddingModel` varchar(64) NOT NULL DEFAULT '' COMMENT '生成该向量的模型名'");
CALL `add_column_if_missing`('rag_chunk', 'embeddingDim',
  "`embeddingDim` smallint unsigned NOT NULL DEFAULT 0 COMMENT '向量维度'");
CALL `add_column_if_missing`('rag_chunk', 'tokenCount',
  "`tokenCount` int unsigned NOT NULL DEFAULT 0 COMMENT '内容 token 数'");
CALL `add_column_if_missing`('rag_document', 'sourcePath',
  "`sourcePath` varchar(512) DEFAULT NULL COMMENT '源文件路径'");
CALL `add_column_if_missing`('rag_document', 'fileHash',
  "`fileHash` char(32) NOT NULL DEFAULT '' COMMENT '文件 md5'");
CALL `add_column_if_missing`('rag_document', 'status',
  "`status` enum('pending','chunking','embedding','ready','failed') NOT NULL DEFAULT 'pending' COMMENT '处理状态'");
CALL `add_column_if_missing`('rag_document', 'chunkCount',
  "`chunkCount` int unsigned NOT NULL DEFAULT 0 COMMENT '分块数量'");
CALL `add_column_if_missing`('message', 'status',
  "`status` enum('aborted','completed','failed') NOT NULL DEFAULT 'completed' COMMENT '状态'");
CALL `add_column_if_missing`('message', 'promptTokens',
  "`promptTokens` bigint NOT NULL DEFAULT 0 COMMENT '提问消耗 token 数'");
CALL `add_column_if_missing`('message', 'completionTokens',
  "`completionTokens` bigint NOT NULL DEFAULT 0 COMMENT '回答消耗 token 数'");
CALL `add_column_if_missing`('message', 'totalTokens',
  "`totalTokens` bigint NOT NULL DEFAULT 0 COMMENT '总消耗 token 数'");

DROP PROCEDURE IF EXISTS `add_column_if_missing`;

-- ---------------------------------------------------------------------------
-- 三、权限点
--     permission.code 有唯一索引，用 INSERT IGNORE 保证重复执行不报错。
--     不写死 id：服务器上的自增 id 和本地不一样，后面全部按 code 关联。
-- ---------------------------------------------------------------------------

INSERT IGNORE INTO `permission` (`code`, `name`, `status`) VALUES
  ('SY:VIEW',    'SY:VIEW',    1),
  ('AI:VIEW',    'AI:VIEW',    1),
  ('AI:CREATE',  'AI:CREATE',  1),
  ('RAG:VIEW',   'RAG:VIEW',   1),
  ('RAG:CREATE', 'RAG:CREATE', 1);

-- ---------------------------------------------------------------------------
-- 四、角色授权
--     规则和代码里的 DEFAULT_USER_PERMISSIONS 保持一致：
--       普通用户：首页 + AI 看/聊 + 知识库查看
--       超管：全部（这里只补 AI / RAG 相关，其余由代码启动时兜底）
--     用 JOIN 按名字取 id，避免服务器上角色 id 不同时挂错。
-- ---------------------------------------------------------------------------

INSERT IGNORE INTO `role_permission` (`roleId`, `permissionId`)
SELECT r.id, p.id
FROM `role` r
JOIN `permission` p
WHERE r.name = 'DEFAULT_USER'
  AND p.code IN ('SY:VIEW', 'AI:VIEW', 'AI:CREATE', 'RAG:VIEW');

INSERT IGNORE INTO `role_permission` (`roleId`, `permissionId`)
SELECT r.id, p.id
FROM `role` r
JOIN `permission` p
WHERE r.name = 'SUPER_ADMIN'
  AND p.code IN ('SY:VIEW', 'AI:VIEW', 'AI:CREATE', 'RAG:VIEW', 'RAG:CREATE');

-- ---------------------------------------------------------------------------
-- 五、菜单
--     前端侧边栏完全由 menu 表驱动，没有这两行就没有入口。
--     权限码的前缀必须能在 menu.code 里找到同名菜单，否则「有权限但菜单不显示」。
-- ---------------------------------------------------------------------------

INSERT INTO `menu` (`code`, `name`, `path`, `icon`, `sort`, `parentId`, `component`, `title`, `type`)
SELECT 'AI', 'Converation', 'Converation', 'LogoElectron', 0, 0, '/views/ai/conversation/index', 'AI', ''
WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `code` = 'AI');

INSERT INTO `menu` (`code`, `name`, `path`, `icon`, `sort`, `parentId`, `component`, `title`, `type`)
SELECT 'RAG', 'RagManage', 'RagManage', 'LibraryOutline', 1, 0, '/views/rag/index', '知识库', ''
WHERE NOT EXISTS (SELECT 1 FROM `menu` WHERE `code` = 'RAG');

-- ---------------------------------------------------------------------------
-- 六、执行完自检（把结果贴出来看，全是期望值就说明到位了）
-- ---------------------------------------------------------------------------

-- 1) 新列是否就位：期望 headingPath 这一行 present=1
SELECT 'rag_chunk.headingPath' AS check_item,
       COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rag_chunk' AND COLUMN_NAME = 'headingPath';

-- 2) rag_chunk 的唯一索引是否就位：期望存在 uk_chunk_doc_seq（ingest 的 orUpdate 依赖它）
SELECT INDEX_NAME, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols, NON_UNIQUE
FROM information_schema.STATISTICS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'rag_chunk'
GROUP BY INDEX_NAME, NON_UNIQUE;

-- 3) 权限点：期望 5 行
SELECT id, code, status FROM `permission`
WHERE code IN ('SY:VIEW', 'AI:VIEW', 'AI:CREATE', 'RAG:VIEW', 'RAG:CREATE')
ORDER BY code;

-- 4) 角色授权：期望 DEFAULT_USER 4 行（无 RAG:CREATE），SUPER_ADMIN 5 行
SELECT r.name AS role_name, p.code
FROM `role_permission` rp
JOIN `role` r ON r.id = rp.roleId
JOIN `permission` p ON p.id = rp.permissionId
WHERE p.code IN ('SY:VIEW', 'AI:VIEW', 'AI:CREATE', 'RAG:VIEW', 'RAG:CREATE')
ORDER BY r.id, p.code;

-- 5) 菜单：期望 AI、RAG 各一行
SELECT id, code, path, component, title FROM `menu` WHERE code IN ('AI', 'RAG');
