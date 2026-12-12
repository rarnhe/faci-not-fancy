
function pPSDEvery1VC(target)

    % 遍历文件夹生成 PSD 图
    %
    % target:
    %   'all' 处理当前目录下所有文件夹
    %   'xxx' 处理指定文件夹

    % 1. 确定文件夹列表
    if strcmpi(target, 'all')

        dirInfo = dir();

        dirInfo = dirInfo([dirInfo.isdir]);

        subfolders = { ...
            dirInfo(~ismember({dirInfo.name}, {'.', '..'})).name};

    else

        subfolders = {target};

    end

    % 2. 逐一处理文件夹
    for i = 1:length(subfolders)

        subfoldername = subfolders{i};

        fprintf('开始处理文件夹: %s\n', subfoldername);

        % 跳过包含 subfab 的文件夹
        if contains(lower(subfoldername), 'subfab')

            fprintf('筛选跳过文件夹: %s (包含 subfab)\n', ...
                subfoldername);

            continue;

        end

        if ~exist(subfoldername, 'dir')

            fprintf('警告: 文件夹 %s 不存在，跳过。\n', ...
                subfoldername);

            continue;

        end

        process_single_folder(subfoldername);

    end

end


function process_single_folder(subfoldername)

    % =====================================================
    % 1. 进入子文件夹
    % =====================================================

    oldDir = pwd;

    cd(subfoldername);

    dirCleanup = onCleanup(@() cd(oldDir));

    % =====================================================
    % 2. 绘制 PSD 底图
    %
    % 输出：
    % PSD_base.svg
    % PSD_base.json
    % =====================================================

    draw_base_guideline('PSD_base.svg');

    % =====================================================
    % 3. 获取 CSV 文件
    % =====================================================

    txtFiles = dir('*.csv');

    numFiles = length(txtFiles);

    if numFiles == 0

        fprintf('  - 文件夹内未发现 .csv 文件。\n');

        return;

    end

    % 获取颜色方案
    tempFig = figure('Visible', 'off');

    colors = get(gca, 'ColorOrder');

    numColors = size(colors, 1);

    close(tempFig);

    % =====================================================
    % 4. 遍历 CSV
    % =====================================================

    for k = 1:numFiles

        fileName = txtFiles(k).name;

        [~, nameOnly, ~] = fileparts(fileName);

        fig = [];

        try

            % -------------------------------------------------
            % 读取数据
            % -------------------------------------------------

            data = load(fileName);

            x_raw = data(:, 1);

            y_raw = data(:, 2);

            % 创建与底图完全相同尺寸的画布
            fig = figure( ...
                'Position', [100, 100, 1600, 600], ...
                'Visible', 'off', ...
                'Color', 'none');

            hold on;

            ax = gca;

            % -------------------------------------------------
            % 颜色分配
            % 每3个文件换一个颜色（对应 X/Y/Z 组）
            % -------------------------------------------------

            pairIdx = ceil(k / 3);

            colorIdx = mod(pairIdx - 1, numColors) + 1;

            isProcessed = false;

            % =================================================
            % PSD 数据
            % =================================================

            if contains(nameOnly, 'PSD')

                y_plot = y_raw .* (9.816^2);

                loglog( ...
                    x_raw, ...
                    y_plot, ...
                    'Color', colors(colorIdx, :), ...
                    'LineWidth', 0.8);

                isProcessed = true;

            % =================================================
            % Time 数据：Welch PSD
            % =================================================

            elseif contains(nameOnly, 'Time')

                dt = x_raw(2) - x_raw(1);

                fs = 1 / dt;

                N = length(y_raw);

                x_end = x_raw(end);

                if x_end < 50

                    j = 4;

                elseif x_end >= 50 && x_end < 100

                    j = 5;

                elseif x_end >= 100

                    j = 6;

                else

                    j = 4;

                end

                Np = 2^(nextpow2(N) - j);

                % 边界自适应保护
                if Np >= N || Np < 2

                    Np = max(2, 2^floor(log2(N / 2)));

                end

                % Hann 窗及 75% 重叠
                window = hann(Np, 'periodic');

                nOverlap = min( ...
                    round(Np * 0.75), ...
                    Np - 1);

                % Welch 功率谱密度
                [pxx, f] = pwelch( ...
                    y_raw, ...
                    window, ...
                    nOverlap, ...
                    Np, ...
                    fs);

                y_plot = pxx .* (9.816^2);

                loglog( ...
                    f, ...
                    y_plot, ...
                    'Color', colors(colorIdx, :), ...
                    'LineWidth', 1);

                isProcessed = true;

            end

            % =================================================
            % 统一坐标系
            % =================================================

            if isProcessed

                configure_psd_axes(ax);

                % 隐藏 CSV 图坐标轴
                % 不影响坐标映射
                ax.XColor = 'none';

                ax.YColor = 'none';

                ax.Color = 'none';

                % 保持矢量导出
                set(fig, 'InvertHardcopy', 'off');

                set(fig, 'PaperPositionMode', 'auto');

                % -------------------------------------------------
                % CSV 只导出 SVG
                % 不生成 JSON
                % -------------------------------------------------

                outputName = [nameOnly, '_PSD.svg'];

                print(fig, outputName, '-dsvg', '-vector');

                fprintf('  - 已生成: %s\n', outputName);

            end

        catch ME

            fprintf('  - 处理文件 %s 出错: %s\n', ...
                fileName, ME.message);

        end

        if ~isempty(fig) && isgraphics(fig)

            close(fig);

        end

    end

    fprintf('文件夹 %s 处理完毕。\n', subfoldername);

end


function draw_base_guideline(saveName)

    % =====================================================
    % 绘制 PSD VC 指标线底图
    %
    % 输出：
    % 1. PSD_base.svg
    % 2. PSD_base.json
    % =====================================================

    % VC-C
    x_vcc = [ ...
        0.1, 0.125, 0.16, 0.2, 0.25, 0.315, ...
        0.4, 0.5, 0.63, 0.8, 1, 1.25, 1.6, ...
        2, 2.5, 3.15, 4, 5, 6.3, 8, 10, ...
        12.5, 16, 20, 25, 31.5, 40, 50, 63, 80, 100];

    y_vcc = [ ...
        2.66385E-09, 3.32981E-09, 4.26216E-09, ...
        5.3277E-09, 6.65963E-09, 8.39113E-09, ...
        1.06554E-08, 1.33193E-08, 1.67823E-08, ...
        2.13108E-08, 2.66385E-08, 3.32981E-08, ...
        4.26216E-08, 5.3277E-08, 6.65963E-08, ...
        8.39113E-08, 1.06554E-07, 1.33193E-07, ...
        1.67823E-07, 2.13108E-07, 2.66385E-07, ...
        3.32981E-07, 4.26216E-07, 5.3277E-07, ...
        6.65963E-07, 8.39113E-07, 1.06554E-06, ...
        1.33193E-06, 1.67823E-06, 2.13108E-06, ...
        2.66385E-06];

    % VC-D
    x_vcd = x_vcc;

    y_vcd = [ ...
        6.66E-10, 8.32E-10, 1.07E-09, ...
        1.33E-09, 1.66E-09, 2.1E-09, ...
        2.66E-09, 3.33E-09, 4.2E-09, ...
        5.33E-09, 6.66E-09, 8.32E-09, ...
        1.07E-08, 1.33E-08, 1.66E-08, ...
        2.1E-08, 2.66E-08, 3.33E-08, ...
        4.2E-08, 5.33E-08, 6.66E-08, ...
        8.32E-08, 1.07E-07, 1.33E-07, ...
        1.66E-07, 2.1E-07, 2.66E-07, ...
        3.33E-07, 4.2E-07, 5.33E-07, ...
        6.66E-07];

    % VC-E
    x_vce = x_vcc;

    y_vce = [ ...
        1.69165E-10, 2.11457E-10, 2.70664E-10, ...
        3.3833E-10, 4.22913E-10, 5.3287E-10, ...
        6.76661E-10, 8.45826E-10, 1.06574E-09, ...
        1.35332E-09, 1.69165E-09, 2.11457E-09, ...
        2.70664E-09, 3.3833E-09, 4.22913E-09, ...
        5.3287E-09, 6.76661E-09, 8.45826E-09, ...
        1.06574E-08, 1.35332E-08, 1.69165E-08, ...
        2.11457E-08, 2.70664E-08, 3.3833E-08, ...
        4.22913E-08, 5.3287E-08, 6.76661E-08, ...
        8.45826E-08, 1.06574E-07, 1.35332E-07, ...
        1.69165E-07];

    % =====================================================
    % 创建画布
    % =====================================================

    fig = figure( ...
        'Position', [100, 100, 1600, 600], ...
        'Visible', 'off');

    hold on;

    ax = gca;

    % =====================================================
    % 绘制 VC 曲线
    % =====================================================

    loglog( ...
        x_vcc, y_vcc, ...
        'r--', ...
        'LineWidth', 2.0);

    loglog( ...
        x_vcd, y_vcd, ...
        'g--', ...
        'LineWidth', 2.0);

    purpleColor = [0.5, 0, 0.5];

    loglog( ...
        x_vce, y_vce, ...
        '--', ...
        'Color', purpleColor, ...
        'LineWidth', 2.0);

    % =====================================================
    % 指标线说明文字
    % =====================================================

    text(101, 2.66385e-06, 'VC-C', ...
        'Color', 'r', ...
        'Rotation', 12, ...
        'FontSize', 13, ...
        'FontWeight', 'normal', ...
        'Interpreter', 'none');

    text(101, 6.66e-07, 'VC-D', ...
        'Color', 'g', ...
        'Rotation', 12, ...
        'FontSize', 13, ...
        'FontWeight', 'normal', ...
        'Interpreter', 'none');

    text(101, 1.69165e-07, 'VC-E', ...
        'Color', purpleColor, ...
        'Rotation', 12, ...
        'FontSize', 13, ...
        'FontWeight', 'normal', ...
        'Interpreter', 'none');

    % =====================================================
    % 坐标轴及网格
    % =====================================================

    grid on;

    ylabel('PSD ((m/s^2)^2/Hz)');

    xlabel('Freq (Hz)');

    ax.FontSize = 30;

    ax.GridColor = [0.8 0.8 0.8];

    ax.GridAlpha = 1;

    set(ax, ...
        'XTick', [0.3, 1, 10, 100, 1000], ...
        'XTickLabel', {'0.3', '1', '10', '100', '1000'});

    set(ax, ...
        'YTick', logspace(-13, -5, 9), ...
        'YTickLabel', { ...
        '1.E-13', ...
        '1.E-12', ...
        '1.E-11', ...
        '1.E-10', ...
        '1.E-09', ...
        '1.E-08', ...
        '1.E-07', ...
        '1.E-06', ...
        '1.E-05'});

    % =====================================================
    % 应用统一坐标系
    % =====================================================

    configure_psd_axes(ax);

    % =====================================================
    % 导出底图 SVG + JSON
    % =====================================================

    set(fig, 'InvertHardcopy', 'off');

    set(fig, 'PaperPositionMode', 'auto');

    export_svg_with_calibration( ...
        fig, ax, saveName, ...
        'Hz', '((m/s^2)^2/Hz)');

    close(fig);

end


function configure_psd_axes(ax)

    % =====================================================
    % PSD 底图与所有 CSV 图共用的坐标配置
    % =====================================================

    xlims = [0.3, 1000];

    ylims = [1e-13, 1e-05];

    % 坐标轴类型和数值范围
    set(ax, ...
        'XLim', xlims, ...
        'YLim', ylims, ...
        'XScale', 'log', ...
        'YScale', 'log');

    % 统一绘图区位置
    set(ax, ...
        'Units', 'normalized', ...
        'Position', [0.12, 0.2, 0.85, 0.75]);

end


function export_svg_with_calibration( ...
    fig, ax, saveName, xUnit, yUnit)

    % =====================================================
    % 导出 SVG 和同名 JSON
    %
    % 本函数只由底图调用
    %
    % JSON 记录：
    %   SVG 画布尺寸
    %   SVG viewBox
    %   绘图区四角像素坐标
    %   X/Y 坐标轴类型
    %   X/Y 数值范围
    %   X/Y 单位
    % =====================================================

    drawnow;

    % =====================================================
    % 1. 获取 SVG 画布尺寸
    % =====================================================

    fig.Units = 'pixels';

    figPos = fig.Position;

    svgWidth = figPos(3);

    svgHeight = figPos(4);

    % =====================================================
    % 2. 获取绘图区像素坐标
    % =====================================================

    plotRect = get_svg_plot_coordinates( ...
        ax, svgWidth, svgHeight);

    % =====================================================
    % 3. 获取坐标轴参数
    % =====================================================

    xlims = ax.XLim;

    ylims = ax.YLim;

    xScale = ax.XScale;

    yScale = ax.YScale;

    % =====================================================
    % 4. 生成 JSON 元数据
    % =====================================================

    calibration.svg.width = svgWidth;

    calibration.svg.height = svgHeight;

    calibration.svg.viewBox = [ ...
        0, 0, svgWidth, svgHeight];

    calibration.plot = plotRect;

    calibration.axes.x.type = xScale;

    calibration.axes.x.min = xlims(1);

    calibration.axes.x.max = xlims(2);

    calibration.axes.x.unit = xUnit;

    calibration.axes.y.type = yScale;

    calibration.axes.y.min = ylims(1);

    calibration.axes.y.max = ylims(2);

    calibration.axes.y.unit = yUnit;

    % =====================================================
    % 5. 导出 SVG
    % =====================================================

    set(fig, 'PaperPositionMode', 'auto');

    print(fig, saveName, '-dsvg', '-vector');

    fprintf('已生成底图: %s\n', saveName);

    % =====================================================
    % 6. 输出同名 JSON
    % =====================================================

    [folder, name, ~] = fileparts(saveName);

    jsonName = fullfile(folder, [name, '.json']);

    jsonText = jsonencode( ...
        calibration, 'PrettyPrint', true);

    fid = fopen(jsonName, 'w', 'n', 'UTF-8');

    if fid == -1

        error('无法创建 JSON 文件: %s', jsonName);

    end

    fileCleanup = onCleanup(@() fclose(fid));

    fwrite(fid, jsonText, 'char');

    fprintf('已生成坐标元数据: %s\n', jsonName);

    fprintf('SVG 画布: %.0f × %.0f px\n', ...
        svgWidth, svgHeight);

    fprintf('Plot X: %.2f ~ %.2f px\n', ...
        plotRect.x1, plotRect.x2);

    fprintf('Plot Y: %.2f ~ %.2f px\n', ...
        plotRect.y1, plotRect.y2);

end


function plotRect = get_svg_plot_coordinates( ...
    ax, svgWidth, svgHeight)

    % =====================================================
    % MATLAB 坐标转换为 SVG 像素坐标
    %
    % SVG 原点：左上角
    % X 正方向：向右
    % Y 正方向：向下
    %
    % 使用 axes.Position
    % =====================================================

    oldUnits = ax.Units;

    ax.Units = 'normalized';

    pos = ax.Position;

    ax.Units = oldUnits;

    % 左上角 X
    plotRect.x1 = pos(1) * svgWidth;

    % 右下角 X
    plotRect.x2 = (pos(1) + pos(3)) * svgWidth;

    % 左上角 Y
    plotRect.y1 = (1 - pos(2) - pos(4)) * svgHeight;

    % 右下角 Y
    plotRect.y2 = (1 - pos(2)) * svgHeight;

end
