export type ManualRow = {
  command: string;
  note: string;
  danger?: boolean;
};

export type ManualSection = {
  id: string;
  title: string;
  rows: ManualRow[];
};

export type ManualGroup = {
  id: string;
  title: string;
  summary: string;
  sections: ManualSection[];
};

export const MANUAL_GROUPS: ManualGroup[] = [
  {
    id: 'manual-basic',
    title: '基础与查看',
    summary: '确认仓库、读取状态、看历史和差异。',
    sections: [
      {
        id: 'manual-basic-repo',
        title: '仓库与状态',
        rows: [
          { command: 'git rev-parse --show-toplevel', note: '确认文件夹是不是 Git 仓库，并输出仓库根目录' },
          { command: 'git status --porcelain=v2 --branch -z', note: '机器可读状态：分支、ahead/behind、暂存与未暂存' },
          { command: 'git status -sb', note: '短格式状态和当前分支追踪关系' },
          { command: 'git ls-files -o --exclude-standard', note: '列出未跟踪且没有被 .gitignore 忽略的文件' },
          { command: 'git check-ignore -v <path>', note: '定位是哪一条忽略规则命中了文件' },
        ],
      },
      {
        id: 'manual-basic-files',
        title: '仓库与文件',
        rows: [
          { command: 'git clone <url> <dir>', note: '把远程仓库完整克隆到本地目录' },
          { command: 'git init', note: '在当前目录初始化一个新的 Git 仓库' },
          { command: 'git mv <old> <new>', note: '移动或重命名文件，并同步更新暂存区' },
          { command: 'git rm <path>', note: '删除文件并同步暂存这次删除' },
          { command: 'git show <sha>:<path>', note: '直接查看某个提交里的单个文件内容' },
        ],
      },
      {
        id: 'manual-basic-history',
        title: '历史与差异',
        rows: [
          { command: 'git log --oneline --decorate --graph -n 30', note: '最近 30 个提交的图形化简史' },
          { command: 'git log --all --graph --oneline --decorate', note: '包含所有本地与远程引用的提交图' },
          { command: 'git show --stat <sha>', note: '查看单个提交的说明、父提交和文件统计' },
          { command: 'git log --stat -n 10', note: '查看最近 10 个提交及每个提交的文件变化统计' },
          { command: 'git diff --stat <from>..<to>', note: '只查看两个版本之间的文件变化统计' },
          { command: 'git diff --no-ext-diff --unified=3 -- <path>', note: '查看工作区相对暂存区的差异' },
          { command: 'git diff --cached -- <path>', note: '查看已暂存、尚未提交的差异' },
          { command: 'git diff <from>..<to> -- <path>', note: '比较两个提交、分支或标签之间的差异' },
          { command: 'git diff --name-status <from>..<to>', note: '只列出变化文件及新增、修改、删除状态' },
          { command: 'git blame -L <start>,<end> -- <path>', note: '逐行追溯某段代码最后由谁、在哪个提交修改' },
        ],
      },
      {
        id: 'manual-basic-search',
        title: '搜索与追溯',
        rows: [
          { command: 'git grep -n <pattern>', note: '在当前工作区文件中搜索文本并输出行号' },
          { command: 'git log -S"<text>" --oneline', note: '找出新增或删除过指定文本的提交' },
          { command: 'git log --grep="<text>" --oneline', note: '按提交说明搜索历史' },
          { command: 'git log --author="<name>" --oneline', note: '按作者筛选提交' },
          { command: 'git shortlog -sn --all', note: '统计所有分支上的提交作者与数量' },
        ],
      },
    ],
  },
  {
    id: 'manual-stage',
    title: '暂存与提交',
    summary: '把改动放进暂存区，生成或修正提交。',
    sections: [
      {
        id: 'manual-stage-index',
        title: '暂存区',
        rows: [
          { command: 'git add -A', note: '把新增、修改、删除全部加入暂存区' },
          { command: 'git add -u', note: '只暂存已跟踪文件的修改与删除，不包含新文件' },
          { command: 'git add -p', note: '按代码块逐段选择要暂存的改动' },
          { command: 'git restore --staged -- <path>', note: '取消暂存，工作区改动仍然保留' },
          { command: 'git rm --cached <path>', note: '停止跟踪文件，但保留本地文件' },
        ],
      },
      {
        id: 'manual-stage-commit',
        title: '创建提交',
        rows: [
          { command: 'git commit -m "<msg>"', note: '用暂存区内容生成一个本地提交，不自动推送' },
          { command: 'git commit -am "<msg>"', note: '跳过 add，直接提交已跟踪文件的修改' },
          { command: 'git commit --amend --no-edit', note: '把当前暂存内容并入上一次提交，保留原说明' },
          { command: 'git commit --amend -m "<msg>"', note: '修正上一次提交并替换提交说明' },
          { command: 'git commit --fixup <sha>', note: '生成 fixup 提交，配合交互式变基自动合并' },
          { command: 'git commit --allow-empty -m "<msg>"', note: '创建一个没有文件变化的空提交' },
          { command: 'git commit -S -m "<msg>"', note: '使用已配置的 GPG 密钥签名提交' },
        ],
      },
    ],
  },
  {
    id: 'manual-branch',
    title: '分支与合并',
    summary: '切换、创建、整理分支，以及合并和变基。',
    sections: [
      {
        id: 'manual-branch-manage',
        title: '分支管理',
        rows: [
          { command: 'git branch -vv', note: '查看本地分支、上游分支和领先/落后数量' },
          { command: 'git branch -a', note: '查看本地与远程所有分支' },
          { command: 'git switch <name>', note: '切换到已有分支' },
          { command: 'git switch -c <name> [<start>]', note: '从当前提交或指定起点创建并切换新分支' },
          { command: 'git branch -m <old> <new>', note: '重命名本地分支' },
          { command: 'git branch -d <name>', note: '删除已经合并的分支' },
          { command: 'git branch -D <name>', note: '强制删除未合并分支；先确认没有未合并提交', danger: true },
          { command: 'git branch --set-upstream-to=origin/<branch> <branch>', note: '给本地分支绑定远程上游' },
        ],
      },
      {
        id: 'manual-branch-integrate',
        title: '合并与变基',
        rows: [
          { command: 'git merge <branch>', note: '把指定分支合并进当前分支' },
          { command: 'git merge --no-ff <branch>', note: '即使可以快进也保留合并提交' },
          { command: 'git merge --squash <branch>', note: '把分支改动压成一个未提交的暂存结果' },
          { command: 'git rebase <upstream>', note: '把当前分支提交逐个重放到新的基点' },
          { command: 'git rebase -i HEAD~<n>', note: '交互式整理最近 n 个提交；不要重写已推送历史', danger: true },
          { command: 'git rebase --onto <newbase> <oldbase> <branch>', note: '把一段提交迁移到新的基点' },
          { command: 'git cherry-pick <sha>', note: '把指定提交的改动复制到当前分支' },
          { command: 'git cherry-pick -n <sha>', note: '复制改动但不自动生成提交，先放在暂存区' },
        ],
      },
      {
        id: 'manual-branch-conflict',
        title: '冲突处理',
        rows: [
          { command: 'git diff --name-only --diff-filter=U', note: '列出所有未解决的冲突文件' },
          { command: 'git checkout --ours -- <path>', note: '冲突时保留当前分支版本' },
          { command: 'git checkout --theirs -- <path>', note: '冲突时保留被合并分支版本' },
          { command: 'git add <path>', note: '手工解决冲突后标记为已解决' },
          { command: 'git merge --continue', note: '冲突全部解决并暂存后完成合并' },
          { command: 'git merge --abort', note: '放弃本次合并，回到合并前状态' },
          { command: 'git rebase --abort', note: '放弃本次变基，回到变基前状态' },
          { command: 'git rebase --continue', note: '解决冲突并暂存后继续变基' },
          { command: 'git cherry-pick --continue', note: '解决冲突并暂存后继续拣选' },
          { command: 'git cherry-pick --abort', note: '放弃本次 cherry-pick' },
          { command: 'git mergetool', note: '调用已配置的可视化工具逐个合并冲突文件' },
        ],
      },
    ],
  },
  {
    id: 'manual-remote',
    title: '远程',
    summary: '配置远程、抓取更新、拉取和推送。',
    sections: [
      {
        id: 'manual-remote-config',
        title: '远程配置',
        rows: [
          { command: 'git remote -v', note: '查看远程名称与 fetch/push 地址' },
          { command: 'git remote add origin <url>', note: '添加名为 origin 的远程仓库' },
          { command: 'git remote set-url origin <url>', note: '修改 origin 的地址' },
          { command: 'git remote remove <name>', note: '移除一个远程配置，不影响本地提交' },
          { command: 'git remote prune origin', note: '清理远程已删除、本地仍保留的追踪分支' },
        ],
      },
      {
        id: 'manual-remote-fetch',
        title: '抓取与拉取',
        rows: [
          { command: 'git fetch --all --prune', note: '抓取所有远程引用并清理失效分支' },
          { command: 'git fetch origin <branch>', note: '只抓取指定远程分支' },
          { command: 'git pull --ff-only', note: '只允许快进拉取，避免自动生成合并提交' },
          { command: 'git pull --rebase', note: '先抓取再把本地提交重放到远程最新提交之后' },
          { command: 'git pull --no-rebase', note: '明确使用合并方式拉取；分叉时生成合并提交' },
          { command: 'git ls-remote --heads origin', note: '不抓取对象，只列出远程分支引用' },
          { command: 'git fetch --tags --prune', note: '同步远程标签并清理失效标签引用' },
        ],
      },
      {
        id: 'manual-remote-push',
        title: '推送与同步',
        rows: [
          { command: 'git push', note: '按当前分支的上游配置推送' },
          { command: 'git push -u origin <branch>', note: '首次推送并设置 upstream' },
          { command: 'git push --force-with-lease', note: '带租约的强制推送；比 --force 安全，但仍会改写远程历史', danger: true },
          { command: 'git push origin --delete <branch>', note: '删除远程分支' },
          { command: 'git push --follow-tags', note: '推送提交时一并推送附注标签' },
          { command: 'git push --tags', note: '推送所有本地标签' },
        ],
      },
    ],
  },
  {
    id: 'manual-undo',
    title: '撤销与回退',
    summary: '撤销工作区、暂存区、提交，或临时保存现场。',
    sections: [
      {
        id: 'manual-undo-worktree',
        title: '工作区与暂存',
        rows: [
          { command: 'git restore --worktree -- <path>', note: '丢弃指定文件的工作区改动' },
          { command: 'git restore --source=<sha> -- <path>', note: '把指定文件恢复成某个提交的版本' },
          { command: 'git restore --staged -- <path>', note: '取消暂存，改动仍留在工作区' },
          { command: 'git clean -nd', note: '预览将被删除的未跟踪文件和目录' },
          { command: 'git clean -fd', note: '真正删除未跟踪文件和目录；删除后无法用 Git 恢复', danger: true },
        ],
      },
      {
        id: 'manual-undo-commit',
        title: '提交回退',
        rows: [
          { command: 'git reset --soft HEAD~1', note: '撤销最近一次提交，改动保留在暂存区' },
          { command: 'git reset --mixed HEAD~1', note: '撤销提交和暂存，改动保留在工作区' },
          { command: 'git reset --hard HEAD~1', note: '丢弃最近一次提交及其改动；高风险操作', danger: true },
          { command: 'git revert <sha>', note: '生成一个反向提交来抵消指定提交，适合已推送历史' },
          { command: 'git revert --no-commit <sha>', note: '只应用反向改动，不自动生成提交' },
        ],
      },
      {
        id: 'manual-undo-stash',
        title: '临时保存（stash）',
        rows: [
          { command: 'git stash push -u -m "<msg>"', note: '保存未提交改动，包含未跟踪文件' },
          { command: 'git stash push -- <path>', note: '只暂存指定路径的改动' },
          { command: 'git stash save "<msg>"', note: '旧式写法；仍可用，但推荐 stash push -m' },
          { command: 'git stash list --date=relative', note: '查看 stash，并按相对时间显示' },
          { command: 'git stash show -p stash@{n}', note: '以补丁形式查看指定 stash 的改动' },
          { command: 'git stash apply stash@{n}', note: '恢复指定 stash，但保留记录' },
          { command: 'git stash apply --index', note: '恢复改动并尝试还原暂存区状态' },
          { command: 'git stash pop stash@{n}', note: '恢复指定 stash，成功后删除该记录' },
          { command: 'git stash branch <branch> stash@{n}', note: '基于 stash 创建新分支并恢复改动' },
          { command: 'git stash drop stash@{n}', note: '删除指定 stash 记录' },
          { command: 'git stash clear', note: '清空所有 stash；不可恢复，高风险操作', danger: true },
        ],
      },
    ],
  },
  {
    id: 'manual-tag',
    title: '标签与发布',
    summary: '给提交打标签，推送标签或清理标签。',
    sections: [
      {
        id: 'manual-tag-manage',
        title: '标签管理',
        rows: [
          { command: 'git tag', note: '列出本地标签' },
          { command: 'git tag -a <name> -m "<msg>"', note: '创建带说明的附注标签' },
          { command: 'git tag -l "<pattern>"', note: '按通配符筛选标签' },
          { command: 'git show <tag>', note: '查看标签指向的提交和说明' },
          { command: 'git tag -d <tag>', note: '删除本地标签' },
        ],
      },
      {
        id: 'manual-tag-publish',
        title: '推送与发布',
        rows: [
          { command: 'git push origin refs/tags/<tag>', note: '只推送指定标签' },
          { command: 'git push origin --delete refs/tags/<tag>', note: '删除远程标签' },
          { command: 'git fetch --tags --prune', note: '同步远程标签' },
        ],
      },
    ],
  },
  {
    id: 'manual-patch',
    title: '补丁与归档',
    summary: '生成补丁、检查并应用补丁，或导出仓库快照。',
    sections: [
      {
        id: 'manual-patch-apply',
        title: '补丁',
        rows: [
          { command: 'git format-patch -1 <sha>', note: '把单个提交导出为 .patch 邮件格式补丁' },
          { command: 'git format-patch <from>..<to> -o <dir>', note: '导出一段提交为多个补丁文件' },
          { command: 'git apply --check <file.patch>', note: '先检查补丁能否干净应用，不修改工作区' },
          { command: 'git apply <file.patch>', note: '把补丁应用到工作区' },
          { command: 'git am <file.patch>', note: '应用 format-patch 生成的补丁并保留提交信息' },
          { command: 'git range-diff <base>...<head> <base2>...<head2>', note: '比较两段提交范围的补丁差异' },
        ],
      },
      {
        id: 'manual-patch-archive',
        title: '归档与导出',
        rows: [
          { command: 'git archive --format=zip HEAD -o <file.zip>', note: '把当前提交导出为 zip，不包含 .git' },
          { command: 'git archive --format=tar.gz <ref> -o <file.tar.gz>', note: '导出指定分支、标签或提交的快照' },
          { command: 'git bundle create <file.bundle> --all', note: '把整个仓库打包成可离线传输的 bundle' },
        ],
      },
    ],
  },
  {
    id: 'manual-recover',
    title: '历史重写与恢复',
    summary: '改写提交历史，或从 reflog 与丢失对象中找回内容。',
    sections: [
      {
        id: 'manual-recover-rewrite',
        title: '历史重写',
        rows: [
          { command: 'git rebase -i <base>', note: '交互式合并、调整顺序、编辑或删除提交' },
          { command: 'git reset --hard ORIG_HEAD', note: '回到上一次变基或重置前的位置', danger: true },
          { command: 'git reflog', note: '查看 HEAD 与分支的移动记录，是找回误删提交的第一入口' },
          { command: 'git reflog show <branch>', note: '查看指定分支的引用移动历史' },
        ],
      },
      {
        id: 'manual-recover-lost',
        title: '找回丢失内容',
        rows: [
          { command: 'git reset --hard <reflog-sha>', note: '把分支恢复到 reflog 中记录的提交；先确认目标', danger: true },
          { command: 'git fsck --lost-found', note: '扫描悬空对象并写入 .git/lost-found' },
          { command: 'git fsck --full', note: '完整检查对象库是否损坏' },
        ],
      },
    ],
  },
  {
    id: 'manual-config',
    title: '配置与诊断',
    summary: '配置身份和换行行为，检查仓库体积、工作树与子模块。',
    sections: [
      {
        id: 'manual-config-identity',
        title: '身份与行为',
        rows: [
          { command: 'git config --list --show-origin', note: '查看所有配置及其来源文件' },
          { command: 'git config --global user.name "<name>"', note: '设置全局提交作者名' },
          { command: 'git config --global user.email "<email>"', note: '设置全局提交邮箱' },
          { command: 'git config --global core.autocrlf input', note: 'macOS/Linux 常用：提交转 LF，检出保留原样' },
          { command: 'git config --global pull.rebase true', note: '让 git pull 默认使用变基' },
          { command: 'git config --global core.quotepath false', note: '让中文文件名正常显示，不转义成八进制' },
        ],
      },
      {
        id: 'manual-config-health',
        title: '仓库体检',
        rows: [
          { command: 'git --version', note: '确认当前系统使用的 Git 版本' },
          { command: 'git count-objects -vH', note: '统计松散对象、打包对象和仓库体积' },
          { command: 'git gc --prune=now', note: '清理无用对象并压缩对象库' },
          { command: 'git rev-parse --short HEAD', note: '获取当前 HEAD 的短 SHA' },
        ],
      },
      {
        id: 'manual-config-worktree',
        title: '工作树与子模块',
        rows: [
          { command: 'git worktree list', note: '列出同一仓库关联的所有工作树' },
          { command: 'git worktree add <path> <branch>', note: '把已有分支检出到另一个目录' },
          { command: 'git worktree remove <path>', note: '移除一个工作树目录' },
          { command: 'git submodule status', note: '查看子模块当前提交与初始化状态' },
          { command: 'git submodule update --init --recursive', note: '初始化并更新所有嵌套子模块' },
        ],
      },
    ],
  },
];
