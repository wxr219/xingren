/**
 * ============================================================
 *  杏仁小站 · 站点配置（腾讯云开发 CloudBase 版）
 *  把下面的内容改成你自己的，然后就能用了
 * ============================================================
 */
window.SITE_CONFIG = {
  // ---------- 站点信息 ----------
  siteName: '杏仁的碎碎念',                 // 网站标题
  subtitle: '欢迎来到杏仁的小窝 ✿ 留下你的碎碎念吧',  // 副标题
  ownerName: '杏仁',                        // 「杏仁的碎碎念」栏目的作者名

  // ---------- 腾讯云开发 CloudBase（必填）----------
  // 在云开发控制台创建「环境」后，把环境 ID 填到这里。
  // 形如：xingren-3gxxxxxx
  cloudbaseEnv: 'xingren219406-d6gknuf9920605b8b',

  // 环境所属地域（默认上海）。如果你的环境开在广州/北京/新加坡，改成对应的：
  //   ap-shanghai / ap-guangzhou / ap-beijing / ap-singapore
  cloudbaseRegion: 'ap-shanghai',

  // ---------- 管理员密码（必填：用于「发布碎碎念」和「查看仅你可见的留言」）----------
  // 默认密码是：xingren2026
  // 强烈建议改成你自己的密码。下面填「密码的 SHA-256 哈希值」。
  // 生成方法：见 README.md，或打开任意浏览器控制台执行
  //   crypto.subtle.digest('SHA-256', new TextEncoder().encode('你的新密码'))
  //     .then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('')))
  adminPasswordHash: 'b66fb070ce7f4963b458ea1fbae120f8e32fc67827fde27636c50cd7cb04186b',

  // ---------- 留言相关 ----------
  defaultName: '匿名友友',                  // 没填名字时显示的名字
  maxContentLength: 1000,                  // 留言文字最大长度
  pageSize: 15,                            // 每次加载的条数
};
