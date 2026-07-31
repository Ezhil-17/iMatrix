from flask import Flask, request, jsonify, session, send_from_directory
import sqlite3
import os
from datetime import datetime

app = Flask(__name__, static_folder='.', static_url_path='')
app.secret_key = 'smartpayroll_super_secret_key_for_sessions'

DATABASE = 'database.db'

def get_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    # Enable foreign keys
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def init_db():
    with get_db() as conn:
        # Create tables
        conn.execute('''
            CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY,
                password TEXT NOT NULL
            )
        ''')
        
        conn.execute('''
            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                company_name TEXT NOT NULL,
                company_address TEXT NOT NULL,
                currency TEXT NOT NULL,
                period TEXT NOT NULL,
                tea_rate REAL NOT NULL,
                days_month INTEGER NOT NULL,
                work_hours REAL NOT NULL,
                additional_expenses REAL NOT NULL
            )
        ''')
        
        conn.execute('''
            CREATE TABLE IF NOT EXISTS employees (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                designation TEXT NOT NULL,
                department TEXT NOT NULL,
                salary REAL NOT NULL,
                tea_days INTEGER NOT NULL
            )
        ''')
        
        conn.execute('''
            CREATE TABLE IF NOT EXISTS attendance (
                employee_id TEXT PRIMARY KEY,
                days_present REAL NOT NULL,
                ot_hours REAL NOT NULL,
                FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
            )
        ''')
        
        conn.execute('''
            CREATE TABLE IF NOT EXISTS saved_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                period TEXT UNIQUE NOT NULL,
                company TEXT NOT NULL,
                employees_count INTEGER NOT NULL,
                total_net REAL NOT NULL,
                date_saved TEXT NOT NULL
            )
        ''')
        
        conn.execute('''
            CREATE TABLE IF NOT EXISTS saved_run_details (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id INTEGER NOT NULL,
                employee_id TEXT NOT NULL,
                name TEXT NOT NULL,
                salary REAL NOT NULL,
                days_present REAL NOT NULL,
                tea_allowance REAL NOT NULL,
                ot_hours REAL NOT NULL,
                ot_amount REAL NOT NULL,
                net_pay REAL NOT NULL,
                designation TEXT NOT NULL,
                FOREIGN KEY (run_id) REFERENCES saved_runs (id) ON DELETE CASCADE
            )
        ''')
        
        conn.commit()

        # Seed admin user
        user = conn.execute("SELECT * FROM users WHERE username = 'admin'").fetchone()
        if not user:
            conn.execute("INSERT INTO users (username, password) VALUES ('admin', 'admin')")
            
        # Seed settings
        settings = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()
        if not settings:
            conn.execute('''
                INSERT INTO settings (id, company_name, company_address, currency, period, tea_rate, days_month, work_hours, additional_expenses)
                VALUES (1, 'iMatrix Technology Solutions', 'Porur, Chennai.', '₹', 'June 2026', 24, 30, 8, 2000)
            ''')
            
        # Seed employees
        emp_count = conn.execute("SELECT COUNT(*) FROM employees").fetchone()[0]
        if emp_count == 0:
            default_employees = [
                ("EMP0001", "Akila R", "Data Conversion Specialist", "Operations", 10000, 26),
                ("EMP0002", "Ezhilarasi A", "Data Conversion Specialist", "Production", 10000, 20),
                ("EMP0003", "Monika V", "Data Conversion Specialist", "Operations", 10000, 25),
                ("EMP0004", "Nadhiya Nani Kanniyappan", "Data Conversion Specialist", "Production", 10000, 20),
                ("EMP0005", "Nirmala B", "Data Conversion Specialist", "Operations", 10000, 24),
                ("EMP0006", "Yasotha Mathivanan", "Data Conversion Specialist", "Production", 10000, 22),
                ("EMP0007", "Abarna S", "Data Conversion Specialist", "Production", 10000, 0),
                ("EMP0008", "Keerthi E", "Data Conversion Specialist", "Operations", 10000, 0),
                ("EMP0009", "Keerthiga S", "Data Conversion Specialist", "Operations", 10000, 0)
            ]
            conn.executemany('''
                INSERT INTO employees (id, name, designation, department, salary, tea_days)
                VALUES (?, ?, ?, ?, ?, ?)
            ''', default_employees)
            
            default_attendance = [
                ("EMP0001", 30.0, 2.5),
                ("EMP0002", 30.0, 0.0),
                ("EMP0003", 30.0, 0.0),
                ("EMP0004", 30.0, 0.0),
                ("EMP0005", 30.0, 0.0),
                ("EMP0006", 30.0, 2.5),
                ("EMP0007", 30.0, 0.0),
                ("EMP0008", 30.0, 0.0),
                ("EMP0009", 30.0, 0.0)
            ]
            conn.executemany('''
                INSERT INTO attendance (employee_id, days_present, ot_hours)
                VALUES (?, ?, ?)
            ''', default_attendance)
            
        conn.commit()

# Helper to verify auth
def is_authenticated():
    return session.get('logged_in') == True

# Route to serve frontend
@app.route('/')
def serve_index():
    return send_from_directory('.', 'index.html')

# Authentication API
@app.route('/api/login', methods=['POST'])
def api_login():
    data = request.get_json() or {}
    username = data.get('username')
    password = data.get('password')
    
    if not username or not password:
        return jsonify({'error': 'Username and password are required.'}), 400
        
    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE username = ? AND password = ?", (username, password)).fetchone()
        if user:
            session['logged_in'] = True
            session['username'] = username
            return jsonify({'success': True, 'message': 'Authenticated successfully.'})
        else:
            return jsonify({'error': 'Invalid credentials.'}), 401

@app.route('/api/logout', methods=['POST'])
def api_logout():
    session.pop('logged_in', None)
    session.pop('username', None)
    return jsonify({'success': True, 'message': 'Logged out successfully.'})

@app.route('/api/check-auth', methods=['GET'])
def api_check_auth():
    return jsonify({'authenticated': is_authenticated()})

# Settings API
@app.route('/api/settings', methods=['GET', 'POST'])
def api_settings():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    if request.method == 'GET':
        with get_db() as conn:
            row = conn.execute("SELECT * FROM settings WHERE id = 1").fetchone()
            if row:
                return jsonify({
                    'companyName': row['company_name'],
                    'companyAddress': row['company_address'],
                    'currency': row['currency'],
                    'period': row['period'],
                    'teaRate': row['tea_rate'],
                    'daysMonth': row['days_month'],
                    'workHours': row['work_hours'],
                    'additionalExpenses': row['additional_expenses']
                })
            return jsonify({'error': 'Settings not found'}), 404
            
    else: # POST
        data = request.get_json() or {}
        try:
            with get_db() as conn:
                conn.execute('''
                    UPDATE settings
                    SET company_name = ?, company_address = ?, currency = ?, period = ?, 
                        tea_rate = ?, days_month = ?, work_hours = ?, additional_expenses = ?
                    WHERE id = 1
                ''', (
                    data.get('companyName', 'iMatrix Technology Solutions'),
                    data.get('companyAddress', 'Porur, Chennai.'),
                    data.get('currency', '₹'),
                    data.get('period', 'June 2026'),
                    float(data.get('teaRate', 24)),
                    int(data.get('daysMonth', 30)),
                    float(data.get('workHours', 8)),
                    float(data.get('additionalExpenses', 2000))
                ))
                conn.commit()
            return jsonify({'success': True, 'message': 'Settings updated successfully.'})
        except Exception as e:
            return jsonify({'error': str(e)}), 500

# Employees API
@app.route('/api/employees', methods=['GET', 'POST'])
def api_employees():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    if request.method == 'GET':
        with get_db() as conn:
            rows = conn.execute("SELECT * FROM employees").fetchall()
            employees_list = []
            for r in rows:
                employees_list.append({
                    'id': r['id'],
                    'name': r['name'],
                    'designation': r['designation'],
                    'department': r['department'],
                    'salary': r['salary'],
                    'teaDays': r['tea_days']
                })
            return jsonify(employees_list)
            
    else: # POST (Add or Update)
        data = request.get_json() or {}
        emp_id = data.get('id')
        name = data.get('name')
        designation = data.get('designation')
        department = data.get('department')
        salary = data.get('salary')
        tea_days = data.get('teaDays', 0)
        action = data.get('action', 'add') # 'add' or 'edit'

        if not emp_id or not name or salary is None:
            return jsonify({'error': 'Missing required fields.'}), 400

        try:
            with get_db() as conn:
                if action == 'add':
                    # Check duplicate
                    existing = conn.execute("SELECT id FROM employees WHERE id = ?", (emp_id,)).fetchone()
                    if existing:
                        return jsonify({'error': f'Employee ID {emp_id} already exists.'}), 400
                        
                    conn.execute('''
                        INSERT INTO employees (id, name, designation, department, salary, tea_days)
                        VALUES (?, ?, ?, ?, ?, ?)
                    ''', (emp_id, name, designation, department, float(salary), int(tea_days)))
                    
                    # Set default attendance
                    # Check if period is set to get defaults
                    settings = conn.execute("SELECT days_month FROM settings WHERE id = 1").fetchone()
                    days_month = settings['days_month'] if settings else 30
                    conn.execute('''
                        INSERT INTO attendance (employee_id, days_present, ot_hours)
                        VALUES (?, ?, 0)
                    ''', (emp_id, float(days_month)))
                else:
                    # Edit
                    conn.execute('''
                        UPDATE employees
                        SET name = ?, designation = ?, department = ?, salary = ?, tea_days = ?
                        WHERE id = ?
                    ''', (name, designation, department, float(salary), int(tea_days), emp_id))
                    
                conn.commit()
            return jsonify({'success': True, 'message': 'Employee saved successfully.'})
        except Exception as e:
            return jsonify({'error': str(e)}), 500

@app.route('/api/employees/<string:emp_id>', methods=['DELETE'])
def api_delete_employee(emp_id):
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        with get_db() as conn:
            conn.execute("DELETE FROM employees WHERE id = ?", (emp_id,))
            conn.commit()
        return jsonify({'success': True, 'message': f'Employee {emp_id} deleted.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Attendance API
@app.route('/api/attendance', methods=['GET'])
def api_get_attendance():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    with get_db() as conn:
        # We join with employees to make sure we return a full record
        rows = conn.execute('''
            SELECT e.id as emp_id, a.days_present, a.ot_hours
            FROM employees e
            LEFT JOIN attendance a ON e.id = a.employee_id
        ''').fetchall()
        
        attendance_dict = {}
        for r in rows:
            # If attendance doesn't exist, use default
            days_present = r['days_present'] if r['days_present'] is not None else 30.0
            ot_hours = r['ot_hours'] if r['ot_hours'] is not None else 0.0
            attendance_dict[r['emp_id']] = {
                'daysPresent': days_present,
                'otHours': ot_hours
            }
        return jsonify(attendance_dict)

@app.route('/api/attendance/save', methods=['POST'])
def api_save_attendance():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    data = request.get_json() or {}
    # Structure of data: { 'attendance': { 'EMP0001': { 'daysPresent': 30, 'otHours': 2 }, ... }, 'employeesTeaDays': { 'EMP0001': 24, ... } }
    attendance_data = data.get('attendance', {})
    tea_days_data = data.get('employeesTeaDays', {})
    
    try:
        with get_db() as conn:
            for emp_id, att in attendance_data.items():
                days_present = float(att.get('daysPresent', 30))
                ot_hours = float(att.get('otHours', 0))
                
                # Update or Insert attendance
                conn.execute('''
                    INSERT INTO attendance (employee_id, days_present, ot_hours)
                    VALUES (?, ?, ?)
                    ON CONFLICT(employee_id) DO UPDATE SET
                        days_present = excluded.days_present,
                        ot_hours = excluded.ot_hours
                ''', (emp_id, days_present, ot_hours))
                
            for emp_id, tea_days in tea_days_data.items():
                conn.execute('''
                    UPDATE employees
                    SET tea_days = ?
                    WHERE id = ?
                ''', (int(tea_days), emp_id))
                
            conn.commit()
        return jsonify({'success': True, 'message': 'Attendance saved successfully.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/attendance/reset', methods=['POST'])
def api_reset_attendance():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        with get_db() as conn:
            # Get default days from settings
            settings = conn.execute("SELECT days_month FROM settings WHERE id = 1").fetchone()
            days_month = settings['days_month'] if settings else 30
            
            # Reset attendance
            conn.execute("UPDATE attendance SET days_present = ?, ot_hours = 0", (float(days_month),))
            # Reset employees tea days
            conn.execute("UPDATE employees SET tea_days = 0")
            conn.commit()
        return jsonify({'success': True, 'message': 'Attendance reset successfully.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/attendance/upload', methods=['POST'])
def api_upload_attendance():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    data = request.get_json() or {}
    # Structured data containing the parsed Excel rows: list of dicts with keys: id, name, designation, department, salary, teaDays, daysPresent, otHours
    employees_data = data.get('employees', [])
    
    try:
        with get_db() as conn:
            # We insert/update employees and their attendance
            for emp in employees_data:
                emp_id = emp.get('id')
                name = emp.get('name')
                designation = emp.get('designation', 'Specialist')
                department = emp.get('department', 'Operations')
                salary = float(emp.get('salary', 10000))
                tea_days = int(emp.get('teaDays', 0))
                days_present = float(emp.get('daysPresent', 30))
                ot_hours = float(emp.get('otHours', 0))
                
                # Check duplicate or insert/update
                conn.execute('''
                    INSERT INTO employees (id, name, designation, department, salary, tea_days)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        designation = excluded.designation,
                        department = excluded.department,
                        salary = excluded.salary,
                        tea_days = excluded.tea_days
                ''', (emp_id, name, designation, department, salary, tea_days))
                
                conn.execute('''
                    INSERT INTO attendance (employee_id, days_present, ot_hours)
                    VALUES (?, ?, ?)
                    ON CONFLICT(employee_id) DO UPDATE SET
                        days_present = excluded.days_present,
                        ot_hours = excluded.ot_hours
                ''', (emp_id, days_present, ot_hours))
                
            conn.commit()
        return jsonify({'success': True, 'message': f'Successfully synced {len(employees_data)} employees from Excel.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Saved Runs API
@app.route('/api/runs', methods=['GET'])
def api_get_runs():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    with get_db() as conn:
        runs_rows = conn.execute("SELECT * FROM saved_runs ORDER BY id DESC").fetchall()
        runs_list = []
        for run in runs_rows:
            details_rows = conn.execute("SELECT * FROM saved_run_details WHERE run_id = ?", (run['id'],)).fetchall()
            details_list = []
            for det in details_rows:
                details_list.append({
                    'employeeId': det['employee_id'],
                    'name': det['name'],
                    'salary': det['salary'],
                    'daysPresent': det['days_present'],
                    'teaAllowance': det['tea_allowance'],
                    'otHours': det['ot_hours'],
                    'otAmount': det['ot_amount'],
                    'netPay': det['net_pay'],
                    'designation': det['designation']
                })
            runs_list.append({
                'id': run['id'],
                'period': run['period'],
                'company': run['company'],
                'employeesCount': run['employees_count'],
                'totalNet': run['total_net'],
                'date': run['date_saved'],
                'details': details_list
            })
        return jsonify(runs_list)

@app.route('/api/runs/save', methods=['POST'])
def api_save_run():
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    data = request.get_json() or {}
    period = data.get('period')
    company = data.get('company')
    employees_count = int(data.get('employeesCount', 0))
    total_net = float(data.get('totalNet', 0))
    details = data.get('details', [])
    date_saved = datetime.now().strftime('%d/%m/%Y, %H:%M:%S')

    if not period or not company:
        return jsonify({'error': 'Missing run parameters.'}), 400

    try:
        with get_db() as conn:
            # Overwrite check
            existing = conn.execute("SELECT id FROM saved_runs WHERE period = ?", (period,)).fetchone()
            if existing:
                run_id = existing['id']
                conn.execute("UPDATE saved_runs SET company = ?, employees_count = ?, total_net = ?, date_saved = ? WHERE id = ?",
                             (company, employees_count, total_net, date_saved, run_id))
                # Delete old details
                conn.execute("DELETE FROM saved_run_details WHERE run_id = ?", (run_id,))
            else:
                cursor = conn.cursor()
                cursor.execute("INSERT INTO saved_runs (period, company, employees_count, total_net, date_saved) VALUES (?, ?, ?, ?, ?)",
                               (period, company, employees_count, total_net, date_saved))
                run_id = cursor.lastrowid
                
            # Insert details
            details_tuples = []
            for det in details:
                details_tuples.append((
                    run_id,
                    det.get('employeeId'),
                    det.get('name'),
                    float(det.get('salary', 0)),
                    float(det.get('daysPresent', 0)),
                    float(det.get('teaAllowance', 0)),
                    float(det.get('otHours', 0)),
                    float(det.get('otAmount', 0)),
                    float(det.get('netPay', 0)),
                    det.get('designation', '')
                ))
                
            conn.executemany('''
                INSERT INTO saved_run_details (run_id, employee_id, name, salary, days_present, tea_allowance, ot_hours, ot_amount, net_pay, designation)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ''', details_tuples)
            
            conn.commit()
        return jsonify({'success': True, 'message': f'Payroll run for {period} saved.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/runs/<int:run_id>', methods=['DELETE'])
def api_delete_run(run_id):
    if not is_authenticated():
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        with get_db() as conn:
            conn.execute("DELETE FROM saved_runs WHERE id = ?", (run_id,))
            conn.commit()
        return jsonify({'success': True, 'message': 'Saved run deleted.'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    # Setup database
    init_db()
    
    print("--------------------------------------------------")
    print("  SmartPayroll Local Server Running               ")
    print("  URL: http://127.0.0.1:5000                     ")
    print("--------------------------------------------------")
    app.run(debug=True, host='127.0.0.1', port=5000)
