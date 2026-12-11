import { useState, useEffect } from "react";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";
const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function Analytics() {

  const [data, setData] = useState([]);
  const [error, setError] = useState("");

  // Retrieve database statistics

  useEffect(() => {

    let cancelled = false;

    async function loadStatistics() {

      try {

        const response = await fetch(
          `${API_URL}/statistics`
        );

        if (!response.ok) {
          throw new Error("Statistics unavailable");
        }

        const result = await response.json();

        if (!cancelled) {
          setData(result);
          setError("");
        }

      } catch {

        if (!cancelled) {
          setError("Unable to load analytics");
        }

      }

    }

    loadStatistics();

    const interval = setInterval(
      loadStatistics, 2000
    );

    return () => {
      cancelled = true;
      clearInterval(interval);
    };

  }, []);

  // Calculate total alerts

  const totalAlerts = data.reduce(
    (sum, item) => sum + item.total, 0
  );

  const drowsiness = data
    .filter(item => item.detection === "EYES CLOSED")
    .reduce((sum, item) => sum + item.total, 0);

  const distractions = data
    .filter(item =>
      ["LOOKING AWAY", "MOBILE PHONE"]
        .includes(item.detection)
    )
    .reduce((sum, item) => sum + item.total, 0);

  const otherWarnings =
    totalAlerts - drowsiness - distractions;

  const colors = [
    "#ff5268",
    "#38e8bc",
    "#38bdf8",
    "#f59e0b",
    "#a78bfa"
  ];

  return (

    <section className="analytics-section">

      <h2>Driver Safety Analytics</h2>

      <p>
        Analysis of recorded driver detection events
      </p>

      {error && <p className="red">{error}</p>}

      <div className="analytics-stats">

        <div className="stat-card">
          <p>Total Alerts</p>
          <h2 className="green">{totalAlerts}</h2>
        </div>

        <div className="stat-card">
          <p>Drowsiness Events</p>
          <h2 className="red">{drowsiness}</h2>
        </div>

        <div className="stat-card">
          <p>Distraction Events</p>
          <h2>{distractions}</h2>
        </div>

        <div className="stat-card">
          <p>Other Warnings</p>
          <h2>{otherWarnings}</h2>
        </div>

      </div>

      <div className="charts-grid">

        <div className="chart-card">

          <h3>Detection Frequency</h3>

          <ResponsiveContainer
            width="100%"
            height={320}
          >

            <BarChart
              data={data}
              margin={{ bottom: 60 }}
            >

              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#243349"
              />

              <XAxis
                dataKey="detection"
                stroke="#94a3b8"
                angle={-20}
                textAnchor="end"
                interval={0}
                tick={{ fontSize: 11 }}
              />

              <YAxis
                stroke="#94a3b8"
                allowDecimals={false}
              />

              <Tooltip
                contentStyle={{
                  background: "#111c2e",
                  border: "1px solid #243349",
                  color: "#ffffff"
                }}
              />

              <Bar
                dataKey="total"
                name="Detection Count"
                radius={[6, 6, 0, 0]}
              >

                {data.map((item, index) => (
                  <Cell
                    key={item.detection}
                    fill={colors[index % colors.length]}
                  />
                ))}

              </Bar>

            </BarChart>

          </ResponsiveContainer>

        </div>

        <div className="chart-card">

          <h3>Detection Distribution</h3>

          <ResponsiveContainer
            width="100%"
            height={320}
          >

            <PieChart>

              <Pie
                data={data}
                dataKey="total"
                nameKey="detection"
                cx="50%"
                cy="45%"
                innerRadius={65}
                outerRadius={100}
                paddingAngle={3}
              >

                {data.map((item, index) => (
                  <Cell
                    key={item.detection}
                    fill={colors[index % colors.length]}
                  />
                ))}

              </Pie>

              <Tooltip />

              <Legend />

            </PieChart>

          </ResponsiveContainer>

          {totalAlerts === 0 && (
            <p>No detection records available.</p>
          )}

        </div>

      </div>

    </section>

  );

}

export default Analytics;