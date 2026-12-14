function LMSDataProcess(target)
% BATCH_EXTRACT_UNV: 自动读取指定或所有的 UNV 文件，并批量提取内部数据到指定文件夹
% 输入参数: 
%   target - 'all' (处理当前目录下所有 .unv 文件) 或 'xxx.unv' (指定 UNV 文件名)

    % 1. 确定要处理的 unv 文件列表
    if strcmpi(target, 'all')
        unvFiles = dir('*.unv');
        if isempty(unvFiles)
            fprintf('当前目录下未找到任何 .unv 文件。\n');
            return;
        end
        fileList = {unvFiles.name};
    else
        % 如果用户输入了文件名但没加后缀，自动补全 .unv
        if length(target) < 4 || ~strcmpi(target(end-3:end), '.unv')
            target = [target, '.unv'];
        end
        
        if ~exist(target, 'file')
            fprintf('错误: 文件 %s 不存在。\n', target);
            return;
        end
        fileList = {target};
    end

    % 2. 逐一遍历 unv 文件进行处理
    for f = 1:length(fileList)
        currentUnvFile = fileList{f};
        [~, unvName, ~] = fileparts(currentUnvFile);
        fprintf('\n==================================================\n');
        fprintf('开始处理 UNV 文件 [%d/%d]: %s\n', f, length(fileList), currentUnvFile);
        
        % 调用核心提取逻辑
        process_single_unv_file(currentUnvFile, unvName);
    end
    fprintf('\n所有任务已执行完毕！\n');
end

%% ---------------- 核心提取子函数 ----------------
function process_single_unv_file(unvFilePath, unvName)
    % 读入数据
    fprintf('正在读入 UNV 文件：%s...\n', unvName);
    try
        % 调用 readuff 函数读取数据
        unv = readuff(unvFilePath); 
    catch ME
        fprintf(2, '读取 UNV 文件失败: %s\n', ME.message);
        return;
    end
    
    % 检查数据合法性
    if ~iscell(unv) || isempty(unv) || ~isfield(unv{1,1}, 'modelName')
        fprintf(2, 'UNV 数据格式不匹配或缺失 modelName，跳过。\n');
        return;
    end
    
    % 准备工作：获取目标文件夹路径
    folderName = unv{1,1}.modelName;
    if ~exist(folderName, 'dir')
        mkdir(folderName);
    end
    
    count = 0; % 用于记录成功提取的文件数量
    for i = 1:length(unv)
        try
            % 检查匹配条件：ID_4 和 d1 同时存在
            if isfield(unv{1,i}, 'ID_4') && isfield(unv{1,i}, 'd1')
                % --- 1. 字符串清洗与文件名构建 ---
                matches = regexp(unv{1,i}.ID_4, '"([^"]+)"', 'tokens');
                if length(matches) >= 2
                    clean_ID4 = [matches{1}{1}, '_', matches{2}{1}];
                else
                    % 备用方案：如果正则没匹配到两个双引号对，则替换特殊字符
                    clean_ID4 = strrep(unv{1,i}.ID_4, '"', '_');
                    clean_ID4 = strrep(clean_ID4, '''', '');
                end
                
                % 处理 d1: 去掉单引号 ', 斜杠 / 和冒号 : 变为 _
                d1_str = num2str(unv{1,i}.d1);
                clean_d1 = strrep(d1_str, '''', '');
                clean_d1 = strrep(clean_d1, '/', '_'); 
                clean_d1 = strrep(clean_d1, ':', '_');

                % 1. 获取原始时间字符串
                rawDateStr = unv{1,i}.date; % 格式为 '07-May-26 15:34:26'
                
                % 2. 使用 datetime 进行解析
                % 'InputFormat' 必须严格匹配你原始字符串的结构
                dtObj = datetime(rawDateStr, 'InputFormat', 'dd-MMM-yy HH:mm:ss', 'Locale', 'en_US');
                
                % 3. 转换为你期望的纯数字紧凑格式 'yyyyMMddHHmmss'
                % yyyy 会自动将 26 识别并补全为 2026
                formattedDateStr = string(dtObj, 'yyyyMMddHHmmss');
                
                % 如果你需要它是一个普通的 char 类型（比如用来做 fprintf 或拼文件名）
                formattedDateChar = char(formattedDateStr);
                
                % 打印测试结果
                % disp(formattedDateChar); % 输出: '20260507153426'
                
                % 生成文件名：ID_4_d1.csv
                fileName = sprintf('%s_%s_%s.csv', clean_ID4, clean_d1, formattedDateChar);
                fullPath = fullfile(folderName, fileName);
                
                % 判断实数/复数
                if isreal(unv{1,i}.measData(2))
                    dataToSave = [unv{1,i}.x(:), unv{1,i}.measData(:)];
                else
                    % 第一列：频率/时间，第二列：实部，第三列：虚部
                    dataToSave = [unv{1,i}.x(:), real(unv{1,i}.measData(:)), imag(unv{1,i}.measData(:))];
                end

                if exist(fullPath, 'file')
                    delete(fullPath);
                end
                
                % 保存为带制表符的 ASCII 文件
                % save(fullPath, 'dataToSave', '-ascii', '-tabs');
                writematrix(dataToSave, fullPath);
                
                %-------------------------------------------------------------------------------
                %-------------------------------------------------------------------------------
                % --- 【同步保存 2】新增的 HDF5 保存逻辑（每秒独立 Dataset 版） ---
                if contains(clean_d1, 'Time')
                    h5Path = fullfile(folderName, sprintf('%s_%s_%s.h5', clean_ID4, clean_d1, formattedDateChar));
        
                    % 1. 前置清除机制：如果已有同名 H5 文件，先彻底删除
                    if exist(h5Path, 'file')
                        delete(h5Path);
                    end
        
                    % 2. 从当前数据结构中动态获取 dt 并计算采样率 fs（向下取整）
                    t_vector = unv{1,i}.x(:);
                    rawSignal = unv{1,i}.measData(:);
                    
                    dt = unv{1,i}.dx;           
                    fs = floor(1 / dt);          % 采样率向下取整
        
                    % 3. 判断实数/复数，并动态构建统一的二维矩阵形式
                    isComplexSignal = ~isreal(rawSignal);
                    if isComplexSignal
                        % 形式 1 (复数)：[time, real(rawSignal), imag(rawSignal)] -> 3列
                        fullMatrix = [t_vector, real(rawSignal), imag(rawSignal)];
                        numCols = 3;
                    else
                        % 形式 2 (实数)：[time, rawSignal] -> 2列
                        fullMatrix = [t_vector, rawSignal];
                        numCols = 2;
                    end
                    
                    % 4. 严格定义数据集的总维度与物理分块维度
                    % 【核心修改】整个数据集在磁盘上的物理尺寸是 [fs, numCols]
                    % 但是底层的 Chunk 块严格限制为 [fs, 1]，即按单列一秒的分块进行物理存储
                    dsetSize = [fs, numCols];
                    chunkSize = [fs, 1];         % 👈 严格满足你要求的 [fs, 1]
        
                    % 5. 按 fs 采样点数循环切分数据并写入
                    totalRows = size(fullMatrix, 1);
                    currentSecond = 1;
                    startIdx = 1;
        
                    while startIdx <= totalRows
                        % 计算当前这一秒的结束行索引
                        endIdx = startIdx + fs - 1;
        
                        % 如果最后剩余点数不足 1s (fs 个点)，直接丢弃并跳出
                        if endIdx > totalRows
                            fprintf('最后剩余 %d 个点不足 1 秒 (fs = %d)，已自动舍弃。\n', totalRows - startIdx + 1, fs);
                            break; 
                        end
        
                        % 截取当前第 currentSecond 秒的完整结构矩阵 [fs x numCols]
                        secData = fullMatrix(startIdx:endIdx, :);
        
                        % 构建当前秒数的数据集名称，实数和复数保持统一命名路径，例如 '/1', '/2' ...
                        datasetName = sprintf('/%d', currentSecond);
        
                        % 创建数据集 [fs x numCols]，指定物理分块为 [fs, 1]
                        h5create(h5Path, datasetName, dsetSize, ...
                                 'Datatype', 'double', ...
                                 'ChunkSize', chunkSize);
        
                        % 直接写入这一秒的多列结构数据
                        h5write(h5Path, datasetName, secData);
        
                        % 步进准备处理下一秒
                        startIdx = startIdx + fs;
                        currentSecond = currentSecond + 1;
                    end
                    %-------------------------------------------------------------------------------
        
                    % ==============================================================================
                    % 写入全局文件根属性（记录元数据，方便任何平台读取时动态解析）
                    % ==============================================================================
                    h5writeatt(h5Path, '/', 'dt', double(dt));
                    h5writeatt(h5Path, '/', 'fs', double(fs));
                    h5writeatt(h5Path, '/', 'date', int64(str2double(formattedDateChar)));
                    h5writeatt(h5Path, '/', 'is_complex', int8(isComplexSignal)); 
                    h5writeatt(h5Path, '/', 'num_cols', double(numCols)); 
                    % ==============================================================================
                end

                count = count + 1;
                % fprintf('已生成文件 [%d]: %s\n', i, fileName);
            end
        catch ME
            fprintf(2, '跳过索引 %d: %s\n', i, ME.message);
        end
    end
    
    % 3. 遍历结束输出
    fprintf('----------------------------\n');
    fprintf('UNV [%s] 提取完毕，共生成 %d 个文件。\n', unvName, count*2);
end
