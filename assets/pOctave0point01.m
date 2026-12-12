
function pOctave0point01(target)

    % 遍历文件夹并生成 1/3 倍频程 RMS 速度图
    % target = 'all' 或指定文件夹名

    if strcmpi(target, 'all')

        dirInfo = dir();
        dirInfo = dirInfo([dirInfo.isdir]);

        subfolders = { ...
            dirInfo(~ismember({dirInfo.name}, {'.', '..'})).name};

    else

        subfolders = {target};

    end

    for i = 1:length(subfolders)

        subfoldername = subfolders{i};

        fprintf('开始处理文件夹: %s\n', subfoldername);

        if ~exist(subfoldername, 'dir')

            fprintf('警告: 文件夹 %s 不存在，跳过。\n', ...
                subfoldername);

            continue;

        end

        process_octave_folder(subfoldername);

    end

end


function process_octave_folder(subfoldername)

    oldDir = pwd;
    cd(subfoldername);

    % =====================================================
    % 1. 绘制 VC 底图
    %    只有底图生成 JSON
    % =====================================================

    draw_VC_base_guideline('1-3-Octave_base.svg');

    txtFiles = dir('*.csv');
    numFiles = length(txtFiles);

    if numFiles == 0

        fprintf('  - 文件夹内未发现 .csv 文件。\n');

        cd(oldDir);

        return;

    end

    % 获取颜色方案
    tempFig = figure('Visible', 'off');

    colors = get(gca, 'ColorOrder');

    numColors = size(colors, 1);

    close(tempFig);

    % =====================================================
    % 2. 逐一处理 CSV
    % =====================================================

    for i = 1:numFiles

        fileName = txtFiles(i).name;

        [~, nameOnly, ~] = fileparts(fileName);

        fig = figure( ...
            'Position', [50, 50, 900, 900], ...
            'Visible', 'off', ...
            'Color', 'none');

        try

            data = load(fileName);

            x_raw = data(:, 1);

            y_raw = data(:, 2);

            hold on;

            ax = gca;

            % 颜色方案：每3个文件换一个颜色
            pairIdx = ceil(i / 3);

            colorIdx = mod(pairIdx - 1, numColors) + 1;

            % 坐标轴初始化
            ax.XColor = [1 1 1];

            ax.YColor = [1 1 1];

            ax.Color = 'none';

            % =================================================
            % 数据处理
            % =================================================

            if contains(nameOnly, 'PSD')

                psd_frequencies = x_raw;

                psd_velocity = y_raw .* 9.816^2 ./ ...
                    ((2 * pi * psd_frequencies).^2);

                [one_third_freq, bands] = ...
                    compute_1_3_octave_base10_iso266( ...
                    psd_frequencies, ...
                    psd_velocity, ...
                    1.25, ...
                    1500);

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

                psd_frequencies = f;

                psd_velocity = pxx .* 9.816^2 ./ ...
                    ((2 * pi * psd_frequencies).^2);

                [one_third_freq, bands] = ...
                    compute_1_3_octave_base10_iso266( ...
                    psd_frequencies, ...
                    psd_velocity, ...
                    1, ...
                    1000);

            else

                one_third_freq = x_raw;

                bands = y_raw;

            end

            % =================================================
            % 绘制 CSV 数据
            % =================================================

            x_line = one_third_freq;

            y_line = bands * 1e6;

            plot(x_line, y_line, ...
                'Color', colors(colorIdx, :), ...
                'LineWidth', 2, ...
                'Marker', 'o', ...
                'MarkerSize', 5, ...
                'MarkerFaceColor', colors(colorIdx, :));

            % =================================================
            % 关键：完全继承底图坐标系
            % =================================================

            configure_octave_axes(ax);

            % CSV 图隐藏坐标轴
            % 不改变坐标范围和绘图区位置

            ax.XColor = 'none';

            ax.YColor = 'none';

            set(fig, 'InvertHardcopy', 'off');

            % 使用与底图一致的画布输出方式
            set(fig, 'PaperPositionMode', 'auto');

            % =================================================
            % CSV 只导出 SVG
            % 不调用 export_svg_with_calibration
            % 不生成 JSON
            % =================================================

            outputName = [nameOnly, '_1-3-Octave.svg'];

            print(fig, outputName, '-dsvg', '-vector');

            fprintf('  - 已生成: %s\n', outputName);

        catch ME

            fprintf('  - 处理文件 %s 出错: %s\n', ...
                fileName, ME.message);

        end

        close(fig);

    end

    fprintf('文件夹 %s 处理完毕。\n', subfoldername);

    cd(oldDir);

end


function draw_VC_base_guideline(saveName)

    % 绘制 VC 曲线底图
    % 同步输出同名 JSON 坐标标定信息

    fig = figure( ...
        'Visible', 'off', ...
        'Position', [50, 50, 900, 900]);

    hold on;

    ax = gca;

    ylabel('1/3 Octave Band RMS Velocity (\mu m/s)');

    xlabel('Freq (Hz)');

    frequency = [0.1, 1000.0];

    purpleColor = [0.5, 0, 0.5];

    offset_factor = 0.628;

    offset_factor1 = 0.372;

    position_line = @(f, v1Hz) v1Hz .* f;

    acceleration_line = @(f, v1Hz) v1Hz ./ f;

    % =====================================================
    % 次要斜线网格
    % =====================================================

    minor_line_color = [0.8 0.8 0.8];

    minor_line_style = ':';

    minor_line_width = 0.5;

    minor_pos_bases = [ ...
        0.0001:0.0001:0.0009, ...
        0.001:0.001:0.009, ...
        0.01:0.01:0.09, ...
        0.1:0.1:0.9, ...
        1:9, ...
        10:10:90];

    for i = 1:length(minor_pos_bases)

        v_base = minor_pos_bases(i) - ...
            minor_pos_bases(i) * offset_factor1;

        loglog(frequency, position_line(frequency, v_base), ...
            'LineStyle', minor_line_style, ...
            'Color', minor_line_color, ...
            'LineWidth', minor_line_width, ...
            'HandleVisibility', 'off');

    end

    minor_acc_bases = [ ...
        0.01:0.01:0.09, ...
        0.1:0.1:0.9, ...
        1:9, ...
        10:10:90, ...
        100:100:900, ...
        1000:1000:9000, ...
        10000:10000:90000];

    for i = 1:length(minor_acc_bases)

        v_base = minor_acc_bases(i) + ...
            minor_acc_bases(i) * offset_factor;

        loglog(frequency, acceleration_line(frequency, v_base), ...
            'LineStyle', minor_line_style, ...
            'Color', minor_line_color, ...
            'LineWidth', minor_line_width, ...
            'HandleVisibility', 'off');

    end

    % =====================================================
    % 主要斜线网格
    % =====================================================

    major_line_color = [0.9 0.9 0.9];

    major_line_style = '-';

    major_line_width = 0.5;

    major_pos_bases = [ ...
        0.001, 0.01, 0.1, 1.0, 10.0, 100.0];

    for i = 1:length(major_pos_bases)

        v_base = major_pos_bases(i) - ...
            major_pos_bases(i) * offset_factor1;

        loglog(frequency, position_line(frequency, v_base), ...
            'LineStyle', major_line_style, ...
            'Color', major_line_color, ...
            'LineWidth', major_line_width, ...
            'HandleVisibility', 'off');

    end

    major_acc_bases = [ ...
        0.01, 0.1, 1.0, 10.0, 100.0, 1000.0, 10000];

    for i = 1:length(major_acc_bases)

        v_base = major_acc_bases(i) + ...
            major_acc_bases(i) * offset_factor;

        loglog(frequency, acceleration_line(frequency, v_base), ...
            'LineStyle', major_line_style, ...
            'Color', major_line_color, ...
            'LineWidth', major_line_width, ...
            'HandleVisibility', 'off');

    end

    % =====================================================
    % VC 曲线
    % =====================================================

    x_data0 = [4, 8.0, 80.0];

    vc_a = [100, 50, 50];

    vc_b = [50, 25, 25];

    x_data = [1.0, 10.0, 80.0];

    vc_c = [12.5, 12.5, 12.5];

    vc_d = [6.25, 6.25, 6.25];

    vc_e = [3.12, 3.12, 3.12];

    loglog(x_data0, vc_a, 'r-', 'LineWidth', 2);

    loglog(x_data0, vc_b, 'r-', 'LineWidth', 2);

    loglog(x_data, vc_c, 'r-', 'LineWidth', 2);

    loglog(x_data, vc_d, 'g-', 'LineWidth', 2);

    loglog(x_data, vc_e, ...
        'Color', purpleColor, 'LineWidth', 2);

    % =====================================================
    % VC 文本标注
    % =====================================================

    text(80, 50, 'VC-A (50 \mum/s)', ...
        'HorizontalAlignment', 'left', ...
        'Color', 'red', ...
        'FontSize', 15);

    text(80, 25, 'VC-B (25 \mum/s)', ...
        'HorizontalAlignment', 'left', ...
        'Color', 'red', ...
        'FontSize', 15);

    text(80, 12.5, 'VC-C (12.5 \mum/s)', ...
        'HorizontalAlignment', 'left', ...
        'Color', 'red', ...
        'FontSize', 15);

    text(80, 6.25, 'VC-D (6.25 \mum/s)', ...
        'HorizontalAlignment', 'left', ...
        'Color', 'green', ...
        'FontSize', 15);

    text(80, 3.12, 'VC-E (3.12 \mum/s)', ...
        'HorizontalAlignment', 'left', ...
        'Color', purpleColor, ...
        'FontSize', 15);

    % =====================================================
    % 加速度标注
    % =====================================================

    text(0.59-0.38, 0.015, '0.1 \mum/s^2', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', 45, ...
        'FontSize', 10);

    text(0.59-0.38, 0.15, '1 \mum/s^2', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', 45, ...
        'FontSize', 10);

    text(0.59-0.38, 1.5, '10 \mum/s^2', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', 45, ...
        'FontSize', 10);

    text(0.59-0.38, 15, '100 \mum/s^2', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', 45, ...
        'FontSize', 10);

    % =====================================================
    % 位移标注
    % =====================================================

    text(0.68-0.44, 0.065, '0.1 \mum', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', -45, ...
        'FontSize', 10);

    text(0.68-0.44, 0.65, '1 \mum', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', -45, ...
        'FontSize', 10);

    text(0.68-0.44, 6.5, '10 \mum', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', -45, ...
        'FontSize', 10);

    text(0.68-0.44, 65, '100 \mum', ...
        'HorizontalAlignment', 'center', ...
        'Rotation', -45, ...
        'FontSize', 10);

    % =====================================================
    % 坐标轴刻度及标签
    % =====================================================

    set(ax, ...
        'XTick', [0.3, 1, 10, 100, 1000], ...
        'YTick', [0.01, 0.1, 1, 10, 100]);

    ax.Box = 'on';

    set(ax, ...
        'XTickLabel', {'0.3', '1', '10', '100', '1000'});

    set(ax, ...
        'YTickLabel', { ...
        '0.01 \mum/s', ...
        '0.1 \mum/s', ...
        '1 \mum/s', ...
        '10 \mum/s', ...
        '100 \mum/s'});

    ax.FontSize = 17;

    grid on;

    % =====================================================
    % 统一应用底图坐标系
    % =====================================================

    configure_octave_axes(ax);

    % =====================================================
    % 底图输出 SVG + JSON
    % =====================================================

    set(fig, 'InvertHardcopy', 'off');

    set(fig, 'PaperPositionMode', 'auto');

    export_svg_with_calibration( ...
        fig, ax, saveName, ...
        'Hz', 'μm/s');

    close(fig);

end


function configure_octave_axes(ax)

    % =====================================================
    % 所有 SVG 共用的坐标系配置
    %
    % X：Log，0.3 ~ 1000 Hz
    % Y：Log，0.01 ~ 180 μm/s
    %
    % 绘图区：
    % Position = [0.15, 0.1, 0.85, 0.83]
    % =====================================================

    xlims = [0.3, 1000];

    ylims = [0.01, 180];

    set(ax, ...
        'XLim', xlims, ...
        'YLim', ylims, ...
        'XScale', 'log', ...
        'YScale', 'log');

    % 对数坐标比例
    xlogrange = log10(xlims(2) / xlims(1));

    ylogrange = log10(ylims(2) / ylims(1));

    set(ax, 'PlotBoxAspectRatio', ...
        [1, ylogrange / xlogrange, 1]);

    % 统一绘图区位置
    set(ax, ...
        'Units', 'normalized', ...
        'Position', [0.15, 0.1, 0.85, 0.83]);

end


function export_svg_with_calibration(fig, ax, saveName, xUnit, yUnit)

    % =====================================================
    % 仅底图调用此函数
    %
    % 输出：
    % 1. SVG
    % 2. 同名 JSON
    %
    % 不依赖 SVG viewBox 属性
    % 使用固定画布尺寸和 MATLAB axes.Position
    % =====================================================

    drawnow;

    % 固定画布尺寸
    fig.Units = 'pixels';

    figPos = fig.Position;

    svgWidth = figPos(3);

    svgHeight = figPos(4);

    % 获取绘图区坐标
    plotRect = get_svg_plot_coordinates( ...
        ax, svgWidth, svgHeight);

    % 获取坐标轴设置
    xlims = ax.XLim;

    ylims = ax.YLim;

    xScale = ax.XScale;

    yScale = ax.YScale;

    % =====================================================
    % 生成 JSON 元数据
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
    % 先导出 SVG
    % =====================================================

    set(fig, 'PaperPositionMode', 'auto');

    print(fig, saveName, '-dsvg', '-vector');

    % =====================================================
    % 再输出同名 JSON
    % =====================================================

    [folder, name, ~] = fileparts(saveName);

    jsonName = fullfile(folder, [name, '.json']);

    jsonText = jsonencode( ...
        calibration, 'PrettyPrint', true);

    fid = fopen(jsonName, 'w', 'n', 'UTF-8');

    if fid == -1

        error('无法创建 JSON 文件: %s', jsonName);

    end

    cleanup = onCleanup(@() fclose(fid));

    fwrite(fid, jsonText, 'char');

    fprintf('  - 已生成坐标元数据: %s\n', jsonName);

    fprintf('  - SVG 画布尺寸: %.3f × %.3f\n', ...
        svgWidth, svgHeight);

    fprintf('  - Plot: X[%.3f, %.3f], Y[%.3f, %.3f]\n', ...
        plotRect.x1, plotRect.x2, ...
        plotRect.y1, plotRect.y2);

end


function plot = get_svg_plot_coordinates(ax, svgWidth, svgHeight)

    % 将 MATLAB 归一化坐标轴位置转换为 SVG 逻辑坐标
    %
    % SVG 原点位于左上角
    % X 轴向右
    % Y 轴向下
    %
    % 使用 axes.Position，而不是 OuterPosition

    oldUnits = ax.Units;

    ax.Units = 'normalized';

    pos = ax.Position;

    ax.Units = oldUnits;

    plot.x1 = pos(1) * svgWidth;

    plot.x2 = (pos(1) + pos(3)) * svgWidth;

    % MATLAB 原点在左下，SVG 原点在左上
    plot.y1 = (1 - pos(2) - pos(4)) * svgHeight;

    plot.y2 = (1 - pos(2)) * svgHeight;

end


function [f_nominal, band_rms] = compute_1_3_octave_base10_iso266( ...
    psd_freq, psd_value, f_min, f_max)

    % 基于 ANSI S1.11 Base-10 物理边界
    % 与 ISO 266 名义频率映射的 1/3 倍频程计算

    % 生成精确中心频率
    n_min = floor(10 * log10(f_min / 1000));

    n_max = ceil(10 * log10(f_max / 1000));

    n_indices = n_min:n_max;

    f_exact = 1000 * (10.^(0.1 * n_indices));

    % =====================================================
    % 数据预处理
    % =====================================================

    psd_freq = psd_freq(:);

    psd_value = psd_value(:);

    pos_idx = psd_freq > 0 & psd_value > 0;

    f_p = psd_freq(pos_idx);

    v_p = psd_value(pos_idx);

    num_bands = length(f_exact);

    band_rms = zeros(num_bands, 1);

    % =====================================================
    % 逐频带计算
    % =====================================================

    for i = 1:num_bands

        fc = f_exact(i);

        f_low = fc * 10^(-0.05);

        f_high = fc * 10^(0.05);

        if isempty(f_p) || ...
                f_low < f_p(1) || ...
                f_high > f_p(end)

            band_rms(i) = NaN;

            continue;

        end

        f_fine = logspace( ...
            log10(f_low), ...
            log10(f_high), ...
            100);

        p_fine = 10.^interp1( ...
            log10(f_p), ...
            log10(v_p), ...
            log10(f_fine), ...
            'linear');

        band_rms(i) = sqrt(trapz(f_fine, p_fine));

    end

    % =====================================================
    % ISO 266 名义频率表
    % =====================================================

    iso_table = [ ...
        0.1, 0.125, 0.16, 0.2, 0.25, 0.315, 0.4, 0.5, 0.63, 0.8, ...
        1, 1.25, 1.6, 2, 2.5, 3.15, 4, 5, 6.3, 8, 10, 12.5, ...
        16, 20, 25, 31.5, 40, 50, 63, 80, 100, ...
        125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, ...
        1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, ...
        8000, 10000, 12500, 16000, 20000];

    f_nominal = zeros(size(f_exact));

    for j = 1:length(f_exact)

        [~, idx] = min(abs( ...
            log10(iso_table) - log10(f_exact(j))));

        f_nominal(j) = iso_table(idx);

    end

    % =====================================================
    % 清理无效数据
    % =====================================================

    valid = ~isnan(band_rms);

    f_nominal = f_nominal(valid);

    band_rms = band_rms(valid);

    f_nominal = f_nominal(:);

    band_rms = band_rms(:);

end
