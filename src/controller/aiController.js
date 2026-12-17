const Expense = require("../models/expenseModel");
const Income = require("../models/incomeModel");
const getDateRange = require("../utils/dateRange");
const { generateFinanceReply } = require("../services/geminiService");

function mergeMonthlyTrends(expenseTrend, incomeTrend) {
  const monthlyMap = new Map();

  for (const item of expenseTrend) {
    const key = `${item.year}-${item.month}`;
    monthlyMap.set(key, {
      year: item.year,
      month: item.month,
      totalExpense: Number(item.totalExpense) || 0,
      totalIncome: 0,
      expenseCount: Number(item.transactionCount) || 0,
    });
  }

  for (const item of incomeTrend) {
    const key = `${item.year}-${item.month}`;
    const existing = monthlyMap.get(key) || {
      year: item.year,
      month: item.month,
      totalExpense: 0,
      totalIncome: 0,
      expenseCount: 0,
    };
    existing.totalIncome = Number(item.totalIncome) || 0;
    monthlyMap.set(key, existing);
  }

  return Array.from(monthlyMap.values()).sort(
    (a, b) => a.year - b.year || a.month - b.month
  );
}

const askFinanceAssistant = async (req, res, next) => {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const { prompt, startDate, endDate, history = [] } = req.body;

    let dateFilter = null;
    try {
      dateFilter = getDateRange({ startDate, endDate });
    } catch (error) {
      if (error.statusCode === 400) {
        return res.status(400).json({
          success: false,
          message: error.message,
        });
      }
      throw error;
    }

    const matchQuery = {
      user: req.user._id,
    };

    if (dateFilter) {
      matchQuery.transactionDate = dateFilter;
    }

    const [
      expenseStatsAgg,
      categoryBreakdown,
      monthlyExpenseTrend,
      incomeStatsAgg,
      monthlyIncomeTrend,
      recentExpensesRaw,
    ] = await Promise.all([
      Expense.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: null,
            totalExpense: { $sum: "$amount" },
            averageExpense: { $avg: "$amount" },
            highestExpense: { $max: "$amount" },
            lowestExpense: { $min: "$amount" },
            transactionCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            totalExpense: 1,
            averageExpense: 1,
            highestExpense: 1,
            lowestExpense: 1,
            transactionCount: 1,
          },
        },
      ]),
      Expense.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: "$category",
            totalExpense: { $sum: "$amount" },
            transactionCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            category: "$_id",
            totalExpense: 1,
            transactionCount: 1,
          },
        },
        { $sort: { totalExpense: -1 } },
      ]),
      Expense.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: {
              year: { $year: "$transactionDate" },
              month: { $month: "$transactionDate" },
            },
            totalExpense: { $sum: "$amount" },
            transactionCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            totalExpense: 1,
            transactionCount: 1,
          },
        },
        { $sort: { year: 1, month: 1 } },
      ]),
      Income.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: null,
            totalIncome: { $sum: "$amount" },
            incomeCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            totalIncome: 1,
            incomeCount: 1,
          },
        },
      ]),
      Income.aggregate([
        { $match: matchQuery },
        {
          $group: {
            _id: {
              year: { $year: "$transactionDate" },
              month: { $month: "$transactionDate" },
            },
            totalIncome: { $sum: "$amount" },
          },
        },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            totalIncome: 1,
          },
        },
        { $sort: { year: 1, month: 1 } },
      ]),
      Expense.find(matchQuery)
        .sort({ transactionDate: -1 })
        .limit(30)
        .select("title amount category transactionDate -_id")
        .lean(),
    ]);

    const expenseStats = expenseStatsAgg[0] || {
      totalExpense: 0,
      averageExpense: 0,
      highestExpense: 0,
      lowestExpense: 0,
      transactionCount: 0,
    };

    const incomeStats = incomeStatsAgg[0] || {
      totalIncome: 0,
      incomeCount: 0,
    };

    const totalExpense = Number(expenseStats.totalExpense) || 0;
    const totalIncome = Number(incomeStats.totalIncome) || 0;
    const netBalance = totalIncome - totalExpense;
    const transactionCount = Number(expenseStats.transactionCount) || 0;

    const monthlyTrends = mergeMonthlyTrends(
      monthlyExpenseTrend,
      monthlyIncomeTrend
    );

    const recentExpenses = recentExpensesRaw.map((item) => ({
      title: item.title,
      amount: item.amount,
      category: item.category,
      date: item.transactionDate
        ? new Date(item.transactionDate).toISOString().slice(0, 10)
        : null,
    }));

    const financialContext = {
      currency: "INR",
      timeframe: {
        startDate: startDate || null,
        endDate: endDate || null,
      },
      totals: {
        totalIncome,
        totalExpense,
        netBalance,
        transactionCount,
        incomeCount: Number(incomeStats.incomeCount) || 0,
        averageExpense: Number(expenseStats.averageExpense) || 0,
        highestExpense: Number(expenseStats.highestExpense) || 0,
        lowestExpense: Number(expenseStats.lowestExpense) || 0,
      },
      categoryBreakdown,
      monthlyTrends,
      recentExpenses,
    };

    const reply = await generateFinanceReply({
      prompt,
      history,
      financialContext,
    });

    return res.status(200).json({
      success: true,
      reply,
      summary: {
        totalIncome,
        totalExpense,
        netBalance,
        transactionCount,
        categoryBreakdown,
        monthlyTrends,
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    return next(error);
  }
};

module.exports = {
  askFinanceAssistant,
};
