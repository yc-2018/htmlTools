/*
 * 内置示例 DDL，用于快速体验识别效果。
 */
(function (root) {
  'use strict';

  root.DDL_SAMPLES = {
    mysql: `-- auto-generated definition
create table w_stock_stock
(
    id                       bigint                        not null comment '主键'
        primary key,
    org_id                   bigint                        null comment '创建组织id',
    creator_id               varchar(50)                   null comment '创建人id',
    creator_name             varchar(50)                   null comment '创建人名称，如果是系统导入，则默认：sys',
    create_time              datetime                      null comment '创建时间',
    updator_id               varchar(50)                   null comment '最后更新人id',
    updator_name             varchar(50)                   null comment '最后更新人名称，如果是系统导入，则默认：sys',
    update_time              datetime                      null comment '最后修改时间',
    version                  bigint         default 0      null,
    tenant_id                bigint                        null comment '租户ID',
    status                   varchar(50)                   not null comment '状态： NORMAL（正常）、LOCKED（锁定）',
    dc_id                    bigint                        not null comment '所属物流中心',
    bin_code                 varchar(32)                   not null comment '货位编码',
    bin_id                   bigint                        not null comment '货位id',
    bin_usage                varchar(200)                  null comment '货位用途',
    product_id               bigint                        not null comment '商品id',
    batch_id                 varchar(36)                   not null comment '批次ID',
    batch_sequence           varchar(38)                   not null comment '库存批次排序号',
    container_id             bigint                        null comment '一级容器id',
    container_barcode        varchar(50)    default '-'    not null,
    second_container_id      bigint                        null comment '二级容器id',
    second_container_barcode varchar(200)                  null comment '二级容器条码',
    settlement_unit          varchar(100)                  null comment '结算单位 QTY数量、WEIGHT重量',
    total_qty                decimal(18, 3) default 0.000  not null,
    available_qty            decimal(18, 3) default 0.000  not null,
    frozen_qty               decimal(18, 3) default 0.000  not null,
    intransit_qty            decimal(18, 3) default 0.000  not null,
    intransit_frozen_qty     decimal(18, 3) default 0.000  not null,
    lock_reason              varchar(128)   default ''     not null,
    modified_date            datetime                      not null comment '最后修改时间',
    qpc_str                  varchar(32)                   not null comment '包装规格',
    qpc                      decimal(18, 3) default 0.000  not null,
    qpc_weight               decimal(18, 2) default 0.00   not null,
    qpc_volume               decimal(18, 2) default 0.00   not null,
    munit                    varchar(50)    default ''     not null,
    price                    decimal(18, 4) default 0.0000 not null,
    remark                   varchar(256)                  null comment '备注',
    object_id                bigint                        not null comment '库存对象id',
    object_type              varchar(100)                  not null comment '库存对象类型',
    stock_type               varchar(100)                  not null comment '库存类型',
    owner_id                 bigint                        not null comment '货主id',
    production_batch         varchar(100)                  null comment '商品生产批号',
    total_qty_str            varchar(100)                  null comment '实物库存件数',
    similar_standard_qty     decimal(18, 3) default 0.000  not null,
    constraint idx_w_stock_stock_biz
        unique (dc_id, bin_id, product_id, status, qpc_str, batch_id, object_id, object_type, owner_id, stock_type,
                container_id, second_container_id)
)
    comment '库存表结构' row_format = DYNAMIC;

create index idx_stock_stock_bin_code
    on w_stock_stock (bin_code);

create index idx_stock_stock_object_type
    on w_stock_stock (object_type);`,

    oracle: `-- auto-generated definition
create table SYS_SQL_QUERY_LIBRARY
(
  QUERY_CODE       VARCHAR2(50)         not null
    primary key,
  QUERY_NAME       VARCHAR2(200)        not null,
  REMARKS          VARCHAR2(1000),
  QUERY_SQL        CLOB                 not null,
  INJECTION_CHECK  CHAR default 'Y'     not null
    check (INJECTION_CHECK IN ('Y', 'N')),
  CREATED_BY       VARCHAR2(50)         not null,
  CREATION_DATE    DATE default SYSDATE not null,
  LAST_UPDATED_BY  VARCHAR2(50),
  LAST_UPDATE_DATE DATE,
  STATUS           CHAR default 'V'     not null
    check (STATUS IN ('V', 'X'))
)
/

comment on table SYS_SQL_QUERY_LIBRARY is '可参数化SQL查询库'
/

comment on column SYS_SQL_QUERY_LIBRARY.QUERY_CODE is '查询代码，主键'
/

comment on column SYS_SQL_QUERY_LIBRARY.QUERY_NAME is '查询名称'
/

comment on column SYS_SQL_QUERY_LIBRARY.REMARKS is '备注说明'
/

comment on column SYS_SQL_QUERY_LIBRARY.QUERY_SQL is '可参数化的SQL查询文本。参数格式示例：@@PARAM_NAME'
/

comment on column SYS_SQL_QUERY_LIBRARY.INJECTION_CHECK is '是否检查SQL注入：Y-是，N-否'
/

comment on column SYS_SQL_QUERY_LIBRARY.CREATED_BY is '创建人ID'
/

comment on column SYS_SQL_QUERY_LIBRARY.CREATION_DATE is '创建日期'
/

comment on column SYS_SQL_QUERY_LIBRARY.LAST_UPDATED_BY is '最后修改人ID'
/

comment on column SYS_SQL_QUERY_LIBRARY.LAST_UPDATE_DATE is '最后修改日期'
/

comment on column SYS_SQL_QUERY_LIBRARY.STATUS is '状态：V-启用，X-禁用'
/`,

    postgresql: `-- PostgreSQL 示例
CREATE TABLE IF NOT EXISTS public.t_order (
    id            BIGSERIAL PRIMARY KEY,
    order_no      VARCHAR(32)  NOT NULL,
    customer_name VARCHAR(64)  NOT NULL,
    mobile        VARCHAR(20),
    email         VARCHAR(128),
    amount        NUMERIC(18,2) NOT NULL DEFAULT 0,
    status        VARCHAR(20)  NOT NULL DEFAULT 'NEW',
    pay_channel   VARCHAR(20),
    is_deleted    BOOLEAN      NOT NULL DEFAULT FALSE,
    ext           JSONB,
    remark        TEXT,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ
);

COMMENT ON TABLE public.t_order IS '订单表';
COMMENT ON COLUMN public.t_order.order_no IS '订单号';
COMMENT ON COLUMN public.t_order.customer_name IS '客户姓名';
COMMENT ON COLUMN public.t_order.mobile IS '手机号';
COMMENT ON COLUMN public.t_order.amount IS '订单金额';
COMMENT ON COLUMN public.t_order.status IS '状态：NEW（新建）、PAID（已支付）、CANCELLED（已取消）';
COMMENT ON COLUMN public.t_order.pay_channel IS '支付渠道：ALIPAY、WECHAT、CARD';
COMMENT ON COLUMN public.t_order.is_deleted IS '是否删除';

ALTER TABLE public.t_order ADD CONSTRAINT uk_t_order_no UNIQUE (order_no);`
  };
})(typeof self !== 'undefined' ? self : this);
